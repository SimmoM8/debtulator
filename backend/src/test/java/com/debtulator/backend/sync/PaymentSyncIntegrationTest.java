package com.debtulator.backend.sync;

import com.debtulator.backend.agreements.AgreementException;
import com.debtulator.backend.agreements.AgreementService;
import com.debtulator.backend.inbox.InboxService;
import com.debtulator.backend.members.MemberService;
import com.debtulator.backend.config.TestDatabaseConfiguration;
import com.debtulator.backend.exceptions.InvalidSyncRequestException;
import com.debtulator.backend.sync.dto.PushSyncRequest;
import com.debtulator.backend.sync.dto.SyncMutationRequest;
import com.debtulator.backend.sync.dto.SyncMutationResult;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@Import(TestDatabaseConfiguration.class)
@ActiveProfiles("test")
@SpringBootTest
class PaymentSyncIntegrationTest {
    @Autowired private SyncService sync;
    @Autowired private MemberService members;
    @Autowired private AgreementService agreements;
    @Autowired private InboxService inbox;
    private final UUID recipient = UUID.randomUUID();
    private UUID pair;
    private UUID sharedDebt;
    private final UUID recipientMember = UUID.randomUUID();

    private void agreeDebt() {
        jdbc.update("insert into auth.users (id) values (?)", recipient);
        jdbc.update("update public.members set linked_user_id = ? where id = ?", recipient, member);
        members.createLinked(recipient, recipientMember, "Bob", owner);
        UUID id = UUID.randomUUID();
        debt(id, "500", "you_owe", "SEK");
        agreements.accept(recipient, agreements.getIncoming(recipient).getFirst().id());
        pair = jdbc.queryForObject("select collaboration_id from public.debts where id = ?", UUID.class, id);
        sharedDebt = id;
    }

    private SyncMutationRequest shared(Long base, String amount) {
        var mutation = payment(payment, base, amount, "0", List.of(part(sharedDebt, amount, "500")));
        mutation.payload().put("share", Map.of("collaborationId", pair.toString(), "agreedRevision", 1));
        return mutation;
    }

    @Test
    void approvalCopiesOnlyAgreedFieldsAndCorrectionsRequireSeparateConsent() {
        agreeDebt();
        var original = shared(null, "200");
        assertThat(push(original).status()).isEqualTo("applied");
        assertThat(push(original).replayed()).isTrue();
        var request = agreements.getIncoming(recipient).getFirst();
        assertThat(request.entityType()).isEqualTo("payment");
        assertThat(request.payload()).containsOnlyKeys("direction", "amount", "title", "paidOn", "currency", "allocations")
                .containsEntry("amount", "200").containsEntry("direction", "you_owe");
        assertThat(inbox.getRequests(recipient, "needs_action", List.of("payment"), 10)).hasSize(1);
        assertThat(sync.bootstrap(recipient, "payment", null, 2).items()).isEmpty();
        agreements.accept(recipient, request.id());
        agreements.accept(recipient, request.id());
        var copy = sync.bootstrap(recipient, "payment", null, 2).items().getFirst().payload();
        assertThat(copy).containsEntry("direction", "received").containsEntry("note", "").containsEntry("amount", "200");
        assertThat(push(shared(0L, "150")).status()).isEqualTo("applied");
        var correction = agreements.getIncoming(recipient).getFirst();
        assertThat(correction.action()).isEqualTo("update");
        agreements.accept(recipient, correction.id());
        assertThat(sync.bootstrap(recipient, "payment", null, 2).items().getFirst().payload()).containsEntry("amount", "150");
        assertThat(push(shared(1L, "100")).status()).isEqualTo("applied");
        agreements.reject(recipient, agreements.getIncoming(recipient).getFirst().id());
        assertThat(applied(sharedDebt)).isEqualByComparingTo("100");
        assertThat(push(new SyncMutationRequest(UUID.randomUUID(), "payment", payment, "delete", 2L, null))
                .status()).isEqualTo("applied");
        var cancellation = agreements.getIncoming(recipient).getFirst();
        assertThat(cancellation.action()).isEqualTo("delete");
        assertThat(cancellation.payload()).containsEntry("amount", "150");
        assertThat(sync.bootstrap(recipient, "payment", null, 2).items()).hasSize(1);
        agreements.accept(recipient, cancellation.id());
        assertThat(sync.bootstrap(recipient, "payment", null, 2).items()).isEmpty();
        assertThat(applied(sharedDebt)).isZero();
    }

    @Test
    void acceptingRechecksWhatTheRecipientStillOwesAndNeverOverwritesTheirPrivateWork() {
        agreeDebt();
        assertThat(push(shared(null, "200")).status()).isEqualTo("applied");
        var request = agreements.getIncoming(recipient).getFirst();
        UUID localDebt = jdbc.queryForObject("select id from public.debts where owner_user_id = ?",
                UUID.class, recipient);
        var independent = payment(UUID.randomUUID(), null, "400", "0", List.of(part(localDebt, "400", "500")));
        independent.payload().put("direction", "received");
        independent.payload().put("memberId", recipientMember.toString());
        assertThat(sync.push(recipient, new PushSyncRequest(List.of(independent))).results().getFirst().status())
                .isEqualTo("applied");
        assertThatThrownBy(() -> agreements.accept(recipient, request.id())).isInstanceOf(AgreementException.class);
        assertThat(applied(localDebt)).isEqualByComparingTo("400");
        assertThat(applied(sharedDebt)).isEqualByComparingTo("200");
        agreements.reject(recipient, request.id());
    }

    @Test
    void correctingOrDeletingAnUnacceptedPaymentWithdrawsTheOldProposal() {
        agreeDebt();
        assertThat(push(shared(null, "200")).status()).isEqualTo("applied");
        var request = agreements.getIncoming(recipient).getFirst();
        assertThat(push(new SyncMutationRequest(UUID.randomUUID(), "payment", payment, "delete", 0L, null))
                .status()).isEqualTo("applied");
        assertThat(agreements.getIncoming(recipient)).isEmpty();
        assertThatThrownBy(() -> agreements.accept(recipient, request.id())).isInstanceOf(AgreementException.class);
        assertThat(applied(sharedDebt)).isZero();
        assertThat(agreements.getStates(owner).getFirst().status()).isEqualTo("agreed");
    }

    @Test
    void privateAndStaleSharesStayPrivateAndRejectionPreservesTheTransfer() {
        agreeDebt();
        var original = shared(null, "200");
        original.payload().remove("share");
        assertThat(push(original).status()).isEqualTo("applied");
        var stale = shared(0L, "175");
        stale.payload().put("share", Map.of("collaborationId", pair.toString(), "agreedRevision", 2));
        assertThat(push(stale).status()).isEqualTo("applied");
        assertThat(agreements.getIncoming(recipient)).isEmpty();
        assertThat(push(shared(1L, "150")).status()).isEqualTo("applied");
        var outdated = agreements.getIncoming(recipient).getFirst();
        assertThat(push(shared(2L, "125")).status()).isEqualTo("applied");
        assertThatThrownBy(() -> agreements.accept(recipient, outdated.id())).isInstanceOf(AgreementException.class);
        agreements.reject(recipient, agreements.getIncoming(recipient).getFirst().id());
        assertThat(applied(sharedDebt)).isEqualByComparingTo("125");
        assertThat(sync.bootstrap(recipient, "payment", null, 2).items()).isEmpty();
    }
    @Autowired private JdbcTemplate jdbc;
    private final UUID owner = UUID.randomUUID();
    private final UUID member = UUID.randomUUID();
    private final UUID dinner = UUID.randomUUID();
    private final UUID hotel = UUID.randomUUID();
    private final UUID payment = UUID.randomUUID();
    private final String created = Instant.now().toString();

    // The shared test context needs allocations removed before other suites reset debts.
    @AfterEach
    void clearPayments() {
        jdbc.update("delete from public.payments where owner_user_id in (?, ?)", owner, recipient);
    }

    @BeforeEach
    void seed() {
        jdbc.update("insert into auth.users (id) values (?)", owner);
        assertThat(push(new SyncMutationRequest(UUID.randomUUID(), "member", member, "upsert", null,
                Map.of("displayName", "Sarah", "createdAt", created))).status()).isEqualTo("applied");
        debt(dinner, "200", "you_owe", "SEK");
        debt(hotel, "500", "you_owe", "SEK");
    }

    private void debt(UUID id, String amount, String direction, String currency) {
        assertThat(push(new SyncMutationRequest(UUID.randomUUID(), "debt", id, "upsert", null,
                Map.of("memberId", member.toString(), "direction", direction, "amount", amount,
                        "currency", currency, "title", "Test", "createdAt", created))).status()).isEqualTo("applied");
    }

    private SyncMutationResult push(SyncMutationRequest mutation) {
        return sync.push(owner, new PushSyncRequest(List.of(mutation))).results().getFirst();
    }

    private Map<String, String> part(UUID id, String amount, String available) {
        return Map.of("debtId", id.toString(), "amount", amount, "available", available);
    }

    private SyncMutationRequest payment(UUID id, Long base, String amount, String credit,
                                        List<Map<String, String>> parts) {
        Map<String, Object> input = new HashMap<>(Map.of(
                "memberId", member.toString(), "currency", "SEK", "direction", "sent",
                "amount", amount, "credit", credit, "paidOn", "2026-12-14",
                "note", "Private note", "allocations", parts));
        if (base == null) input.put("createdAt", created);
        return new SyncMutationRequest(UUID.randomUUID(), "payment", id, "upsert", base, input);
    }

    private BigDecimal applied(UUID id) {
        return jdbc.queryForObject("""
                select coalesce(sum(amount), 0) from public.payment_allocations where debt_id = ?
                """, BigDecimal.class, id);
    }

    @Test
    void mixedTransferSharesOnlyAgreedLinesAndOneOutsideTotal() {
        agreeDebt();
        UUID second = UUID.randomUUID();
        debt(second, "300", "you_owe", "SEK");
        agreements.accept(recipient, agreements.getIncoming(recipient).getFirst().id());
        UUID secondPair = jdbc.queryForObject("select collaboration_id from public.debts where id = ?", UUID.class, second);
        var transfer = payment(payment, null, "1000", "100", List.of(
                part(sharedDebt, "500", "500"), part(second, "200", "300"), part(dinner, "200", "200")));
        transfer.payload().put("share", List.of(Map.of("collaborationId", pair.toString(), "agreedRevision", 1),
                Map.of("collaborationId", secondPair.toString(), "agreedRevision", 1)));
        assertThat(push(transfer).status()).isEqualTo("applied");
        var requests = agreements.getIncoming(recipient);
        assertThat(requests).hasSize(1);
        var payload = requests.getFirst().payload();
        assertThat(payload).containsEntry("amount", "700").containsEntry("total", "1000").containsEntry("outside", "300");
        assertThat(payload.toString()).doesNotContain(dinner.toString(), "Private note", "credit", member.toString());
        assertThat((List<?>) payload.get("allocations")).hasSize(2);
        agreements.accept(recipient, requests.getFirst().id());
        var copy = sync.bootstrap(recipient, "payment", null, 2).items().getFirst().payload();
        assertThat(copy).containsEntry("amount", "700").containsEntry("credit", "0").containsEntry("note", "");
        assertThat((List<?>) copy.get("allocations")).hasSize(2);
        assertThat(push(new SyncMutationRequest(UUID.randomUUID(), "payment", payment, "delete", 0L, null)).status())
                .isEqualTo("applied");
        agreements.accept(recipient, agreements.getIncoming(recipient).getFirst().id());
        assertThat(sync.bootstrap(recipient, "payment", null, 2).items()).isEmpty();
    }

    @Test
    void explicitlyMatchingAnIndependentCopyDoesNotCountItTwice() {
        agreeDebt();
        UUID targetId = UUID.randomUUID();
        UUID localDebt = jdbc.queryForObject("select id from public.debts where owner_user_id = ?", UUID.class, recipient);
        var independent = payment(targetId, null, "200", "0", List.of(part(localDebt, "200", "500")));
        independent.payload().put("direction", "received");
        independent.payload().put("memberId", recipientMember.toString());
        assertThat(sync.push(recipient, new PushSyncRequest(List.of(independent))).results().getFirst().status())
                .isEqualTo("applied");
        assertThat(push(shared(null, "200")).status()).isEqualTo("applied");
        var request = agreements.getIncoming(recipient).getFirst();
        assertThatThrownBy(() -> agreements.acceptPaymentMatch(recipient, request.id(), UUID.randomUUID()))
                .isInstanceOf(AgreementException.class);
        agreements.acceptPaymentMatch(recipient, request.id(), targetId);
        assertThat(applied(localDebt)).isEqualByComparingTo("200");
        assertThat(sync.bootstrap(recipient, "payment", null, 2).items()).hasSize(1);
        assertThat(push(shared(0L, "125")).status()).isEqualTo("applied");
        agreements.accept(recipient, agreements.getIncoming(recipient).getFirst().id());
        assertThat(applied(localDebt)).isEqualByComparingTo("125");
        assertThat(sync.bootstrap(recipient, "payment", null, 2).items().getFirst().payload())
                .containsEntry("note", "Private note");
    }

    @Test
    void reverseDebtIsPrivateAndFollowsTheOriginatingPayment() {
        agreeDebt();
        UUID reverse = UUID.randomUUID();
        var transfer = payment(payment, null, "550", "0", List.of(part(hotel, "500", "500")));
        transfer.payload().put("reverse", Map.of("debtId", reverse.toString(), "amount", "50"));
        assertThat(push(transfer).status()).isEqualTo("applied");
        assertThat(sync.bootstrap(owner, "payment", null, 2).items().getFirst().payload())
                .containsEntry("reverse", transfer.payload().get("reverse"));
        assertThat(agreements.getIncoming(recipient)).isEmpty();
        assertThat(jdbc.queryForObject("select direction from public.debts where id = ?", String.class, reverse))
                .isEqualTo("they_owe");
        assertThat(push(new SyncMutationRequest(UUID.randomUUID(), "debt", reverse, "delete", 0L, null)).status())
                .isEqualTo("rejected");
        assertThat(push(new SyncMutationRequest(UUID.randomUUID(), "payment", payment, "delete", 0L, null)).status())
                .isEqualTo("applied");
        assertThat(jdbc.queryForObject("select deleted_at is not null from public.debts where id = ?", Boolean.class, reverse))
                .isTrue();
    }

    @Test
    void multiPaymentDebtDeletionRollsBackOnOneStaleTransferThenRetriesTogether() {
        UUID other = UUID.randomUUID();
        assertThat(push(payment(payment, null, "100", "0", List.of(part(hotel, "100", "500")))).status()).isEqualTo("applied");
        assertThat(push(payment(other, null, "50", "0", List.of(part(hotel, "50", "400")))).status()).isEqualTo("applied");
        var first = Map.of("id", payment.toString(), "version", 0,
                "payload", payment(payment, 0L, "100", "100", List.of()).payload());
        var second = new HashMap<String, Object>();
        second.put("id", other.toString());
        second.put("version", 9);
        second.put("payload", payment(other, 0L, "50", "0", List.of(part(dinner, "50", "200"))).payload());
        Map<String, Object> input = Map.of("paymentCorrections", List.of(first, second), "removeDebt", true);
        assertThat(push(new SyncMutationRequest(UUID.randomUUID(), "debt", hotel, "upsert", 0L, input)).status())
                .isEqualTo("conflict");
        assertThat(applied(hotel)).isEqualByComparingTo("150");
        assertThat(applied(dinner)).isZero();
        second.put("version", 0);
        var correction = new SyncMutationRequest(UUID.randomUUID(), "debt", hotel, "upsert", 0L, input);
        assertThat(push(correction).status()).isEqualTo("applied");
        assertThat(push(correction).replayed()).isTrue();
        assertThat(applied(hotel)).isZero();
        assertThat(applied(dinner)).isEqualByComparingTo("50");
    }

    @Test
    void retriesRestoreOneWholeSplitAndCorrectionsKeepHistory() {
        var create = payment(payment, null, "500", "0",
                List.of(part(dinner, "200", "200"), part(hotel, "300", "500")));
        assertThat(push(create).status()).isEqualTo("applied");
        assertThat(push(create).replayed()).isTrue();
        assertThat(applied(hotel)).isEqualByComparingTo("300");
        assertThat(sync.startBootstrap(owner, true).entityTypes()).containsExactly("member", "debt", "payment");
        assertThatThrownBy(() -> sync.startBootstrap(owner)).isInstanceOf(InvalidSyncRequestException.class);
        var page = sync.bootstrap(owner, "payment", null, 2);
        assertThat(page.items()).hasSize(1);
        assertThat(page.items().getFirst().payload()).containsEntry("amount", "500");
        assertThat(sync.pull(owner, 0, 100).changes().getLast().payload()).isEqualTo(page.items().getFirst().payload());
        assertThat(sync.bootstrap(UUID.randomUUID(), "payment", null, 2).items()).isEmpty();
        assertThat(push(new SyncMutationRequest(UUID.randomUUID(), "debt", hotel, "delete", 0L, null)).status())
                .isEqualTo("rejected");

        var edit = payment(payment, 0L, "150", "0", List.of(part(hotel, "150", "500")));
        assertThat(push(edit).version()).isEqualTo(1);
        assertThat(applied(dinner)).isEqualByComparingTo("0");
        assertThat(applied(hotel)).isEqualByComparingTo("150");
        assertThat(push(payment(payment, 0L, "50", "50", List.of())).status()).isEqualTo("conflict");
        var delete = new SyncMutationRequest(UUID.randomUUID(), "payment", payment, "delete", 1L, null);
        assertThat(push(delete).version()).isEqualTo(2);
        assertThat(push(delete).replayed()).isTrue();
        assertThat(applied(hotel)).isEqualByComparingTo("0");
        assertThat(sync.bootstrap(owner, "payment", null, 2).items()).isEmpty();
        assertThat(jdbc.queryForList("""
                select snapshot ->> 'amount' from public.payment_revisions where payment_id = ? order by version
                """, String.class, payment)).containsExactly("500", "150", "150");
    }

    @Test
    void rejectsInvalidSplitsWithoutPartialEffects() {
        UUID opposite = UUID.randomUUID();
        UUID euro = UUID.randomUUID();
        debt(opposite, "50", "they_owe", "SEK");
        debt(euro, "50", "you_owe", "EUR");
        for (UUID bad : List.of(opposite, euro, UUID.randomUUID())) {
            assertThat(push(payment(payment, null, "210", "0", List.of(
                    part(dinner, "200", "200"), part(bad, "10", "50")))).status()).isEqualTo("rejected");
        }
        var first = part(dinner, "50", "200");
        assertThat(push(payment(payment, null, "100", "0", List.of(first, first))).status()).isEqualTo("rejected");
        assertThat(push(payment(payment, null, "100", "0", List.of(first))).status()).isEqualTo("rejected");
        assertThat(push(payment(payment, null, "1.001", "1.001", List.of())).status()).isEqualTo("rejected");
        assertThat(push(payment(payment, null, "201", "0", List.of(part(dinner, "201", "200")))).status())
                .isEqualTo("rejected");
        assertThat(applied(dinner)).isEqualByComparingTo("0");
        assertThat(sync.bootstrap(owner, "payment", null, 10).items()).isEmpty();
        assertThat(push(payment(payment, null, "200", "200", List.of())).status()).isEqualTo("applied");
        assertThat(applied(dinner)).isEqualByComparingTo("0");
    }

    @Test
    void keepsPrivateAmountsOwnerScopedForLinkedMembersAndSupportsReceivedMoney() {
        UUID other = UUID.randomUUID();
        jdbc.update("insert into auth.users (id) values (?)", other);
        UUID refund = UUID.randomUUID();
        debt(refund, "10.15", "they_owe", "SEK");
        jdbc.update("update public.members set linked_user_id = ? where id = ?", other, member);
        var transfer = payment(payment, null, "12.15", "2", List.of(part(refund, "10.15", "10.15")));
        transfer.payload().put("direction", "received");
        assertThat(push(transfer).status()).isEqualTo("applied");
        assertThat(applied(refund)).isEqualByComparingTo("10.15");
        assertThat(sync.pull(other, 0, 100).changes()).isEmpty();
        assertThat(sync.bootstrap(other, "payment", null, 2).items()).isEmpty();
        var forged = payment(payment, 0L, "2", "2", List.of());
        assertThat(sync.push(other, new PushSyncRequest(List.of(forged))).results().getFirst().status())
                .isEqualTo("conflict");
        assertThat(applied(refund)).isEqualByComparingTo("10.15");
    }

    @Test
    void aCompetingTransferNeedsANewPreviewEvenIfBothWouldFit() {
        var input = List.of(part(hotel, "100", "500"));
        var first = CompletableFuture.supplyAsync(() -> push(payment(payment, null, "100", "0", input)));
        var second = push(payment(UUID.randomUUID(), null, "100", "0", input));
        assertThat(List.of(first.join().status(), second.status())).containsExactlyInAnyOrder("applied", "conflict");
        assertThat(applied(hotel)).isEqualByComparingTo("100");
    }
}
