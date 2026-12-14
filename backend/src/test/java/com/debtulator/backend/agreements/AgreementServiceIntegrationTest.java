package com.debtulator.backend.agreements;

import com.debtulator.backend.config.TestDatabaseConfiguration;
import com.debtulator.backend.debts.Debt;
import com.debtulator.backend.debts.DebtRepository;
import com.debtulator.backend.debts.DebtService;
import com.debtulator.backend.debts.DebtServiceException;
import com.debtulator.backend.members.MemberService;
import com.debtulator.backend.profiles.ProfileService;
import com.debtulator.backend.sync.SyncChangeRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@Import(TestDatabaseConfiguration.class)
@ActiveProfiles("test")
@SpringBootTest
class AgreementServiceIntegrationTest {
    @Autowired private AgreementService agreementService;
    @Autowired private DebtService debtService;
    @Autowired private DebtRepository debtRepository;
    @Autowired private MemberService memberService;
    @Autowired private ProfileService profileService;
    @Autowired private SyncChangeRepository syncChangeRepository;
    @Autowired private JdbcTemplate jdbcTemplate;

    private UUID aliceUserId;
    private UUID bobUserId;
    private UUID aliceBobMemberId;

    @BeforeEach
    void setUp() {
        jdbcTemplate.update("delete from public.agreement_entity_states");
        jdbcTemplate.update("delete from public.agreement_requests");
        jdbcTemplate.update("delete from public.member_link_requests");
        jdbcTemplate.update("delete from public.user_discovery_rate_limits");
        jdbcTemplate.update("delete from public.sync_mutations");
        jdbcTemplate.update("delete from public.sync_changes");
        jdbcTemplate.update("delete from public.debt_collaborations");
        jdbcTemplate.update("delete from public.debts");
        jdbcTemplate.update("delete from public.members");
        jdbcTemplate.update("delete from auth.users");

        aliceUserId = createUser("alice@example.com", "Alice");
        bobUserId = createUser("bob@example.com", "Bob");

        aliceBobMemberId = UUID.randomUUID();
        memberService.createLinked(
                aliceUserId,
                aliceBobMemberId,
                "Bob",
                bobUserId
        );
        memberService.createLinked(
                bobUserId,
                UUID.randomUUID(),
                "Alice",
                aliceUserId
        );

        syncChangeRepository.deleteAll();
    }

    @Test
    void linkedDebtIsPrivateImmediatelyAndPendingUntilAccepted() {
        UUID debtId = UUID.randomUUID();

        Debt debt = debtService.create(
                aliceUserId,
                debtId,
                aliceBobMemberId,
                "they_owe",
                new BigDecimal("100.00"),
                "SEK",
                "Dinner",
                null,
                Instant.now()
        );

        assertThat(
                agreementService.getStates(aliceUserId).getFirst().status()
        ).isEqualTo("pending");

        var incoming = agreementService.getIncoming(bobUserId);
        assertThat(incoming).hasSize(1);
        assertThat(incoming.getFirst().action()).isEqualTo("create");
        assertThat(incoming.getFirst().payload())
                .containsEntry("amount", "100");

        Long privateVersionBeforeApproval = debt.getVersion();

        agreementService.accept(
                bobUserId,
                incoming.getFirst().id()
        );

        Debt agreed = debtRepository.findById(debtId).orElseThrow();
        assertThat(agreed.getVersion()).isEqualTo(privateVersionBeforeApproval);
        assertThat(agreed.getAmount()).isEqualByComparingTo("100.00");
        assertThat(
                agreementService.getStates(aliceUserId).getFirst().status()
        ).isEqualTo("agreed");
        assertThat(agreementService.getAgreed(bobUserId))
                .extracting(response -> response.id())
                .contains(incoming.getFirst().id());
    }

    @Test
    void rejectionDoesNotUndoPrivateDebtChange() {
        Debt debt = debtService.create(
                aliceUserId,
                UUID.randomUUID(),
                aliceBobMemberId,
                "they_owe",
                new BigDecimal("100.00"),
                "SEK",
                "Dinner",
                null,
                Instant.now()
        );
        agreementService.accept(
                bobUserId,
                agreementService.getIncoming(bobUserId).getFirst().id()
        );

        Debt current = debtRepository.findById(debt.getId()).orElseThrow();
        Debt edited = debtService.update(
                aliceUserId,
                current.getId(),
                current.getVersion(),
                aliceBobMemberId,
                "they_owe",
                new BigDecimal("125.00"),
                "SEK",
                "Dinner corrected",
                null
        );

        assertThat(edited.getAmount()).isEqualByComparingTo("125.00");
        assertThat(
                agreementService.getStates(aliceUserId).getFirst().status()
        ).isEqualTo("pending");

        UUID requestId = agreementService.getIncoming(bobUserId).getFirst().id();
        agreementService.reject(bobUserId, requestId);

        Debt rejected = debtRepository.findById(debt.getId()).orElseThrow();
        assertThat(rejected.getAmount()).isEqualByComparingTo("125.00");
        assertThat(rejected.getTitle()).isEqualTo("Dinner corrected");
        assertThat(
                agreementService.getStates(aliceUserId).getFirst().status()
        ).isEqualTo("disagreed");
    }

    @Test
    void furtherPrivateEditsSupersedePendingProposalInsteadOfBlockingUser() {
        Debt debt = debtService.create(
                aliceUserId,
                UUID.randomUUID(),
                aliceBobMemberId,
                "they_owe",
                new BigDecimal("10.00"),
                "SEK",
                "Taxi",
                null,
                Instant.now()
        );

        UUID firstRequestId = agreementService
                .getIncoming(bobUserId)
                .getFirst()
                .id();

        Debt current = debtRepository.findById(debt.getId()).orElseThrow();
        debtService.update(
                aliceUserId,
                current.getId(),
                current.getVersion(),
                aliceBobMemberId,
                "they_owe",
                new BigDecimal("11.00"),
                "SEK",
                "Taxi",
                null
        );

        var currentIncoming = agreementService.getIncoming(bobUserId);
        assertThat(currentIncoming).hasSize(1);
        assertThat(currentIncoming.getFirst().id())
                .isNotEqualTo(firstRequestId);
        assertThat(currentIncoming.getFirst().payload())
                .containsEntry("amount", "11");

        String oldStatus = jdbcTemplate.queryForObject(
                "select status from public.agreement_requests where id = ?",
                String.class,
                firstRequestId
        );
        assertThat(oldStatus).isEqualTo("superseded");
    }

    @Test
    void unlinkedDebtRemainsPrivateAndCreatesNoAgreementRequest() {
        UUID unlinkedMemberId = UUID.randomUUID();
        memberService.create(
                aliceUserId,
                unlinkedMemberId,
                "Charlie",
                Instant.now()
        );

        Debt debt = debtService.create(
                aliceUserId,
                UUID.randomUUID(),
                unlinkedMemberId,
                "you_owe",
                new BigDecimal("20.00"),
                "SEK",
                "Private note",
                null,
                Instant.now()
        );

        assertThat(
                agreementService.getStates(aliceUserId).getFirst().status()
        ).isEqualTo("private");
        assertThat(agreementService.getIncoming(bobUserId)).isEmpty();
    }

    @Test
    void privateTitlesSurviveApprovalIncludingRenamesWhileWaiting() {
        Debt original = dinner();
        var initial = agreementService.getIncoming(bobUserId).getFirst();
        Debt renamed = rename(original, "Alice only");
        var proposal = agreementService.getIncoming(bobUserId).getFirst();
        assertThat(proposal.id()).isEqualTo(initial.id());
        assertThat(proposal.payload()).containsEntry("title", "Dinner");
        agreementService.accept(bobUserId, initial.id());

        Debt bob = debtRepository.findAll().stream()
                .filter(row -> row.getOwnerUserId().equals(bobUserId)).findFirst().orElseThrow();
        assertThat(bob.getTitle()).isEqualTo("Dinner");
        rename(bob, "Bob only");
        assertThat(agreementService.getIncoming(aliceUserId)).isEmpty();

        LocalDate due = LocalDate.of(2027, 1, 10);
        Debt edited = debtService.update(aliceUserId, original.getId(), renamed.getVersion(),
                aliceBobMemberId, "they_owe", BigDecimal.TEN, "SEK", "Alice only", due);
        var change = agreementService.getIncoming(bobUserId).getFirst();
        assertThat(change.payload()).containsEntry("title", "Dinner");
        rename(edited, "My new label");
        assertThat(agreementService.getIncoming(bobUserId)).extracting(r -> r.id())
                .containsExactly(change.id());
        agreementService.accept(bobUserId, change.id());

        Debt aliceAfter = debtRepository.findById(original.getId()).orElseThrow();
        Debt bobAfter = debtRepository.findById(bob.getId()).orElseThrow();
        assertThat(aliceAfter.getTitle()).isEqualTo("My new label");
        assertThat(bobAfter.getTitle()).isEqualTo("Bob only");
        assertThat(bobAfter.getDueDate()).isEqualTo(due);
        assertThat(aliceAfter.getAgreedRevision()).isEqualTo(2L);
        assertThat(jdbcTemplate.queryForList("""
                select snapshot ->> 'title' from public.debt_revisions
                where debt_id = ? order by version
                """, String.class, original.getId()))
                .containsExactly("Dinner", "Alice only", "Alice only");
    }

    @Test
    void keepsPreLinkEditsPrivateAndLocksMemberAfterApproval() {
        UUID other = UUID.randomUUID();
        memberService.create(aliceUserId, other, "Other", Instant.now());
        Debt historical = debtService.create(aliceUserId, UUID.randomUUID(), other,
                "you_owe", BigDecimal.ONE, "SEK", "Old", null, Instant.now());
        // Simulate a pre-link private debt on the now linked member.
        jdbcTemplate.update("update public.debts set member_id = ? where id = ?",
                aliceBobMemberId, historical.getId());
        debtService.update(aliceUserId, historical.getId(), historical.getVersion(),
                aliceBobMemberId, "you_owe", BigDecimal.TEN, "SEK", "Old", null);
        assertThat(agreementService.getIncoming(bobUserId)).isEmpty();

        Debt debt = dinner();
        agreementService.accept(bobUserId, agreementService.getIncoming(bobUserId).getFirst().id());
        assertThatThrownBy(() -> debtService.update(aliceUserId, debt.getId(), debt.getVersion(),
                other, "they_owe", BigDecimal.TEN, "SEK", "Dinner", null))
                .isInstanceOfSatisfying(DebtServiceException.class, error ->
                        assertThat(error.getReason()).isEqualTo(DebtServiceException.Reason.MEMBER_LOCKED));
    }

    @Test
    void rejectingCancellationKeepsTheRecipientsDebtAndMarksTheDispute() {
        Debt alice = dinner();
        agreementService.accept(bobUserId, agreementService.getIncoming(bobUserId).getFirst().id());
        Debt edited = rename(alice, "My private title");
        debtService.delete(aliceUserId, alice.getId(), edited.getVersion());
        var cancellation = agreementService.getIncoming(bobUserId).getFirst();
        assertThat(cancellation.action()).isEqualTo("delete");
        assertThat(cancellation.payload()).containsEntry("title", "Dinner");
        agreementService.reject(bobUserId, cancellation.id());
        assertThat(debtRepository.findById(alice.getId()).orElseThrow().getDeletedAt()).isNotNull();
        Debt bob = debtRepository.findAll().stream()
                .filter(row -> row.getOwnerUserId().equals(bobUserId)).findFirst().orElseThrow();
        assertThat(bob.getDeletedAt()).isNull();
        assertThat(bob.getAmount()).isEqualByComparingTo("10");
        assertThat(bob.getAgreementStatus()).isEqualTo("disagreed");
    }

    @Test
    void acceptingCancellationRemovesBothDebtsAndRetainsTheirVersions() {
        Debt alice = dinner();
        agreementService.accept(bobUserId, agreementService.getIncoming(bobUserId).getFirst().id());
        debtService.delete(aliceUserId, alice.getId(), alice.getVersion());
        assertThat(debtRepository.findAll()).filteredOn(d -> d.getDeletedAt() == null).hasSize(1);
        agreementService.accept(bobUserId, agreementService.getIncoming(bobUserId).getFirst().id());
        assertThat(debtRepository.findAll()).hasSize(2).allMatch(d -> d.getDeletedAt() != null);
        assertThat(jdbcTemplate.queryForObject("select count(*) from public.debt_revisions", Integer.class))
                .isEqualTo(2);
    }

    private Debt dinner() {
        return debtService.create(aliceUserId, UUID.randomUUID(), aliceBobMemberId,
                "they_owe", BigDecimal.TEN, "SEK", "Dinner", null, Instant.now());
    }

    private Debt rename(Debt debt, String title) {
        return debtService.update(debt.getOwnerUserId(), debt.getId(), debt.getVersion(),
                debt.getMemberId(), debt.getDirection(), debt.getAmount(), debt.getCurrency(),
                title, debt.getDueDate());
    }

    private UUID createUser(String email, String name) {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update(
                "insert into auth.users (id, email) values (?, ?)",
                id,
                email
        );
        profileService.update(id, null, name, null, "SEK");
        return id;
    }
}
