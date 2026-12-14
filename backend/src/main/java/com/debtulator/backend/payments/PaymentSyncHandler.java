package com.debtulator.backend.payments;

import com.debtulator.backend.agreements.AgreementService;
import com.debtulator.backend.currencies.CurrencyRepository;
import com.debtulator.backend.debts.DebtRepository;
import com.debtulator.backend.members.MemberRepository;
import com.debtulator.backend.sync.SyncBootstrapBatch;
import com.debtulator.backend.sync.SyncChangeCommand;
import com.debtulator.backend.sync.SyncChangeWriter;
import com.debtulator.backend.sync.SyncEntityHandler;
import com.debtulator.backend.sync.SyncEntityType;
import com.debtulator.backend.sync.SyncErrorCode;
import com.debtulator.backend.sync.SyncHandlerResult;
import com.debtulator.backend.sync.SyncMutationCommand;
import com.debtulator.backend.sync.SyncOperation;
import com.debtulator.backend.sync.SyncPayloads;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

@Component
@RequiredArgsConstructor
public class PaymentSyncHandler implements SyncEntityHandler {
    private final PaymentRepository payments;
    private final PaymentAgreements proposals;
    private final ReverseDebtService reverseDebts;
    private final AgreementService agreements;
    private final MemberRepository members;
    private final DebtRepository debts;
    private final CurrencyRepository currencies;
    private final SyncChangeWriter changes;
    private final Clock clock;

    @Override
    public SyncEntityType entityType() {
        return SyncEntityType.PAYMENT;
    }

    @Override
    public SyncBootstrapBatch bootstrap(UUID owner, UUID after, int limit) {
        var rows = payments.page(owner, after, limit + 1);
        var page = rows.subList(0, Math.min(limit, rows.size()));
        return new SyncBootstrapBatch(page, page.isEmpty() ? null : page.getLast().entityId(), rows.size() > limit);
    }

    private SyncHandlerResult reverseConflict(Long version) {
        return SyncHandlerResult.conflict(version, SyncErrorCode.VERSION_CONFLICT,
                "Review payments on the reverse debt before changing it.");
    }

    // SyncMutationProcessor wraps one full transfer, revision and retry receipt in a transaction.
    @Override
    public SyncHandlerResult applyMutation(UUID owner, SyncMutationCommand command) {
        UUID id = command.entityId();
        var current = payments.lock(owner, id).orElse(null);
        Long previous = current == null ? null : current.version();
        if (current != null && current.deleted()) {
            return SyncHandlerResult.conflict(previous, SyncErrorCode.ENTITY_DELETED, "Payment was deleted.");
        }
        if (!Objects.equals(previous, command.baseVersion())) {
            return SyncHandlerResult.conflict(previous, SyncErrorCode.VERSION_CONFLICT, "Review the updated payment.");
        }

        long version = previous == null ? 0 : previous + 1;
        Instant now = clock.instant();
        if (command.operation() == SyncOperation.DELETE) {
            if (previous == null) {
                return SyncHandlerResult.rejected(SyncErrorCode.BASE_VERSION_REQUIRED, "Missing payment version.");
            }
            if (!reverseDebts.replace(owner, current, null, now)) return reverseConflict(previous);
            payments.delete(owner, id, version, now);
            agreements.replacePaymentProposal(owner, id, proposals.build(owner, id, version, null, now), now);
            changes.record(owner, List.of(new SyncChangeCommand(entityType(), id, SyncOperation.DELETE, null)));
            return SyncHandlerResult.applied(version);
        }

        PaymentInput input;
        try {
            var code = SyncPayloads.requireString(command.payload(), "currency");
            var currency = currencies.findById(code).orElse(null);
            if (currency == null || !currency.isEnabled()) {
                return SyncHandlerResult.rejected(SyncErrorCode.CURRENCY_NOT_SUPPORTED, "Unavailable currency.");
            }
            input = PaymentInput.parse(command.payload(), current == null ? null : current.createdAt(),
                    currency.getDecimalPlaces());
        } catch (IllegalArgumentException error) {
            return SyncHandlerResult.rejected(SyncErrorCode.INVALID_PAYLOAD, error.getMessage());
        }

        if (current != null && (!current.member().equals(input.memberId()) ||
                !current.direction().equals(input.direction()) || !current.currency().equals(input.currency()))) {
            return SyncHandlerResult.rejected(SyncErrorCode.INVALID_PAYLOAD, "Payment identity cannot change.");
        }
        if (members.findForUpdate(input.memberId(), owner).filter(m -> m.getDeletedAt() == null).isEmpty()) {
            return SyncHandlerResult.rejected(SyncErrorCode.MEMBER_NOT_FOUND, "Unknown payment member.");
        }
        String direction = input.direction().equals("sent") ? "you_owe" : "they_owe";
        for (var part : input.allocations()) {
            var debt = debts.findForUpdate(part.debtId(), owner).orElse(null);
            if (debt == null || debt.getDeletedAt() != null || !input.memberId().equals(debt.getMemberId())
                    || !direction.equals(debt.getDirection()) || !input.currency().equals(debt.getCurrency())) {
                return SyncHandlerResult.rejected(SyncErrorCode.INVALID_PAYLOAD, "Ineligible debt for this payment.");
            }
            var available = debt.getAmount().subtract(payments.alreadyApplied(owner, part.debtId(), id));
            if (part.available().compareTo(available) != 0) {
                return SyncHandlerResult.conflict(previous, SyncErrorCode.VERSION_CONFLICT,
                        "The outstanding balance changed. Review the split again.");
            }
            if (part.amount().compareTo(available) > 0) {
                return SyncHandlerResult.rejected(SyncErrorCode.INVALID_PAYLOAD, "Allocation exceeds debt balance.");
            }
        }

        if (!reverseDebts.replace(owner, current, input, now)) return reverseConflict(previous);
        var snapshot = payments.save(owner, id, input, version, now);
        agreements.replacePaymentProposal(owner, id, proposals.build(owner, id, version, input, now), now);
        changes.record(owner, List.of(new SyncChangeCommand(entityType(), id, SyncOperation.UPSERT, snapshot)));
        return SyncHandlerResult.applied(version);
    }
}
