package com.debtulator.backend.debts;

import com.debtulator.backend.agreements.AgreementProjection;
import com.debtulator.backend.agreements.AgreementService;
import com.debtulator.backend.currencies.Currency;
import com.debtulator.backend.currencies.CurrencyService;
import com.debtulator.backend.currencies.CurrencyServiceException;
import com.debtulator.backend.members.Member;
import com.debtulator.backend.members.MemberRepository;
import com.debtulator.backend.payments.PaymentRepository;
import com.debtulator.backend.sync.SyncChangeCommand;
import com.debtulator.backend.sync.SyncChangeWriter;
import com.debtulator.backend.sync.SyncEntityType;
import com.debtulator.backend.sync.SyncOperation;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional(noRollbackFor = DebtServiceException.class)
public class DebtService {
    private static final int AMOUNT_MAX_INTEGER_DIGITS = 30;
    private static final Set<String> DIRECTIONS = Set.of("you_owe", "they_owe");

    private final PaymentRepository paymentRepository;
    private final DebtRepository debtRepository;
    private final MemberRepository memberRepository;
    private final CurrencyService currencyService;
    private final DebtMapper debtMapper;
    private final SyncChangeWriter syncChangeWriter;
    private final AgreementService agreementService;
    private final Clock clock;

    public Debt create(
            UUID ownerUserId,
            UUID debtId,
            UUID memberId,
            String direction,
            BigDecimal amount,
            String currency,
            String title,
            LocalDate dueDate,
            Instant createdAt
    ) {
        Currency selectedCurrency = requireEnabledCurrency(currency);
        Member member = validateValues(
                ownerUserId,
                memberId,
                direction,
                amount,
                selectedCurrency,
                title
        );

        if (debtRepository.existsById(debtId)) {
            throw new DebtServiceException(
                    DebtServiceException.Reason.ALREADY_EXISTS,
                    null,
                    "The debt already exists."
            );
        }

        Instant now = Instant.now(clock);
        Debt debt = new Debt(
                debtId,
                ownerUserId,
                memberId,
                direction,
                amount,
                selectedCurrency.getCode(),
                title,
                dueDate,
                createdAt,
                now
        );

        debtRepository.saveAndFlush(debt);

        AgreementProjection projection = agreementService.recordDebtMutation(
                ownerUserId,
                member,
                debt,
                "create"
        );

        recordUpsert(ownerUserId, debt, projection);
        return debt;
    }

    public Debt update(
            UUID ownerUserId,
            UUID debtId,
            long expectedVersion,
            UUID memberId,
            String direction,
            BigDecimal amount,
            String currency,
            String title,
            LocalDate dueDate
    ) {
        Debt debt = requireExisting(ownerUserId, debtId);

        if (!debt.getVersion().equals(expectedVersion)) {
            throw new DebtServiceException(
                    DebtServiceException.Reason.VERSION_CONFLICT,
                    debt.getVersion(),
                    "The debt has changed since this device last synchronized."
            );
        }

        Currency selectedCurrency = requireCurrency(currency);
        if (!selectedCurrency.getCode().equals(debt.getCurrency())
                && !selectedCurrency.isEnabled()) {
            throw new DebtServiceException(
                    DebtServiceException.Reason.CURRENCY_NOT_SUPPORTED,
                    null,
                    "The selected currency is not supported."
            );
        }

        Member member = validateValues(
                ownerUserId,
                memberId,
                direction,
                amount,
                selectedCurrency,
                title
        );

        requireIndependent(debt);
        boolean sameMember = debt.getMemberId().equals(memberId);
        if (!sameMember && (debt.getCollaborationId() != null || debt.getAgreedRevision() != null)) {
            throw new DebtServiceException(
                    DebtServiceException.Reason.MEMBER_LOCKED,
                    debt.getVersion(),
                    "An approved debt cannot move to another member."
            );
        }

        boolean sameObligation = sameMember
                && debt.getAmount().compareTo(amount) == 0
                && debt.getCurrency().equals(selectedCurrency.getCode())
                && debt.getDirection().equals(direction);
        if (!sameMember || !debt.getCurrency().equals(selectedCurrency.getCode())
                || !debt.getDirection().equals(direction) || paymentRepository.exceeds(ownerUserId, debtId, amount)) {
            requireUnallocated(debt);
        }

        boolean sameTerms = sameObligation && Objects.equals(debt.getDueDate(), dueDate);
        // Linking a member later never opts their historical debts into sharing.
        boolean personalEdit = sameTerms || (sameMember && "private".equals(debt.getAgreementStatus()));

        Instant now = Instant.now(clock);
        debt.update(
                memberId,
                direction,
                amount,
                selectedCurrency.getCode(),
                title,
                dueDate,
                now
        );
        debtRepository.flush();

        AgreementProjection projection = personalEdit
                ? agreementService.recordPrivateEdit(debt, expectedVersion)
                : agreementService.recordDebtMutation(ownerUserId, member, debt, "update");

        recordUpsert(ownerUserId, debt, projection);
        return debt;
    }

    private void requireIndependent(Debt debt) {
        if (paymentRepository.isReverseDebt(debt.getOwnerUserId(), debt.getId())) {
            throw new DebtServiceException(DebtServiceException.Reason.PAYMENTS_EXIST,
                    debt.getVersion(), "Change the original payment to edit this reverse debt.");
        }
    }

    private void requireUnallocated(Debt debt) {
        if (paymentRepository.hasAllocations(debt.getOwnerUserId(), debt.getId())) {
            throw new DebtServiceException(DebtServiceException.Reason.PAYMENTS_EXIST,
                    debt.getVersion(), "Review payments before changing this debt.");
        }
    }

    public Long delete(
            UUID ownerUserId,
            UUID debtId,
            long expectedVersion
    ) {
        Debt debt = debtRepository.findForUpdate(debtId, ownerUserId).orElse(null);
        if (debt == null) return null;
        if (debt.getDeletedAt() != null) return debt.getVersion();

        if (!debt.getVersion().equals(expectedVersion)) {
            throw new DebtServiceException(
                    DebtServiceException.Reason.VERSION_CONFLICT,
                    debt.getVersion(),
                    "The debt has changed since this device last synchronized."
            );
        }

        Member member = memberRepository
                .findByIdAndOwnerUserIdAndDeletedAtIsNull(
                        debt.getMemberId(),
                        ownerUserId
                )
                .orElseThrow(() -> new DebtServiceException(
                        DebtServiceException.Reason.MEMBER_NOT_FOUND,
                        debt.getVersion(),
                        "The selected member does not exist."
                ));

        Instant now = Instant.now(clock);
        requireIndependent(debt);
        requireUnallocated(debt);
        debt.delete(now);
        debtRepository.flush();

        agreementService.recordDeletedDebt(ownerUserId, member, debt);

        syncChangeWriter.record(
                ownerUserId,
                List.of(new SyncChangeCommand(
                        SyncEntityType.DEBT,
                        debt.getId(),
                        SyncOperation.DELETE,
                        null
                ))
        );

        return debt.getVersion();
    }

    private Debt requireExisting(UUID ownerUserId, UUID debtId) {
        Debt debt = debtRepository.findForUpdate(debtId, ownerUserId)
                .orElseThrow(() -> new DebtServiceException(
                        DebtServiceException.Reason.NOT_FOUND,
                        null,
                        "The debt no longer exists."
                ));
        if (debt.getDeletedAt() != null) {
            throw new DebtServiceException(
                    DebtServiceException.Reason.DELETED,
                    debt.getVersion(),
                    "The debt has been deleted."
            );
        }
        return debt;
    }

    private Member validateValues(
            UUID ownerUserId,
            UUID memberId,
            String direction,
            BigDecimal amount,
            Currency currency,
            String title
    ) {
        if (!DIRECTIONS.contains(direction)) {
            throw new DebtServiceException(
                    DebtServiceException.Reason.INVALID_DIRECTION,
                    null,
                    "direction must be 'you_owe' or 'they_owe'."
            );
        }

        if (!isValidAmount(amount, currency.getDecimalPlaces())) {
            throw new DebtServiceException(
                    DebtServiceException.Reason.INVALID_AMOUNT,
                    null,
                    "amount must be positive, have at most "
                            + AMOUNT_MAX_INTEGER_DIGITS
                            + " integer digits, and at most "
                            + currency.getDecimalPlaces()
                            + " decimal places for "
                            + currency.getCode()
                            + "."
            );
        }

        if (title == null || title.codePointCount(0, title.length()) > 120) {
            throw new DebtServiceException(
                    DebtServiceException.Reason.INVALID_TITLE,
                    null,
                    "title must not exceed 120 characters."
            );
        }

        return memberRepository
                .findByIdAndOwnerUserIdAndDeletedAtIsNull(
                        memberId,
                        ownerUserId
                )
                .orElseThrow(() -> new DebtServiceException(
                        DebtServiceException.Reason.MEMBER_NOT_FOUND,
                        null,
                        "The selected member does not exist."
                ));
    }

    private Currency requireCurrency(String code) {
        try {
            return currencyService.require(code);
        } catch (CurrencyServiceException exception) {
            throw new DebtServiceException(
                    DebtServiceException.Reason.CURRENCY_NOT_SUPPORTED,
                    null,
                    "The selected currency is not supported."
            );
        }
    }

    private Currency requireEnabledCurrency(String code) {
        try {
            return currencyService.requireEnabled(code);
        } catch (CurrencyServiceException exception) {
            throw new DebtServiceException(
                    DebtServiceException.Reason.CURRENCY_NOT_SUPPORTED,
                    null,
                    "The selected currency is not supported."
            );
        }
    }

    private boolean isValidAmount(BigDecimal amount, int allowedDecimalPlaces) {
        if (amount == null || amount.signum() <= 0) return false;

        BigDecimal normalized = amount.stripTrailingZeros();
        int scale = Math.max(normalized.scale(), 0);
        int integerDigits = Math.max(
                normalized.precision() - normalized.scale(),
                0
        );

        return scale <= allowedDecimalPlaces
                && integerDigits <= AMOUNT_MAX_INTEGER_DIGITS;
    }

    private void recordUpsert(
            UUID ownerUserId,
            Debt debt,
            AgreementProjection projection
    ) {
        syncChangeWriter.record(
                ownerUserId,
                List.of(new SyncChangeCommand(
                        SyncEntityType.DEBT,
                        debt.getId(),
                        SyncOperation.UPSERT,
                        debtMapper.toSyncPayload(debt, projection)
                ))
        );
    }
}
