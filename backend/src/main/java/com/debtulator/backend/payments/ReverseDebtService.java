package com.debtulator.backend.payments;

import com.debtulator.backend.debts.Debt;
import com.debtulator.backend.debts.DebtMapper;
import com.debtulator.backend.debts.DebtRepository;
import com.debtulator.backend.sync.SyncChangeCommand;
import com.debtulator.backend.sync.SyncChangeWriter;
import com.debtulator.backend.sync.SyncEntityType;
import com.debtulator.backend.sync.SyncOperation;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
class ReverseDebtService {
    private final DebtRepository debts;
    private final PaymentRepository payments;
    private final DebtMapper mapper;
    private final SyncChangeWriter changes;

    // This debt is a private consequence of the payment. Never initiate a separate linked proposal.
    boolean replace(UUID owner, PaymentRepository.Current current, PaymentInput input, Instant now) {
        UUID previous = current == null ? null : current.reverse();
        var next = input == null ? null : input.reverse();
        if (previous == null && next == null) return true;
        Debt debt;
        if (previous == null) {
            if (debts.existsById(next.debtId())) return false;
            debt = new Debt(next.debtId(), owner, input.memberId(),
                    input.direction().equals("sent") ? "they_owe" : "you_owe",
                    next.amount(), input.currency(), "Overpayment", null, now, now);
            debts.saveAndFlush(debt);
        } else {
            debt = debts.findForUpdate(previous, owner).orElse(null);
            if (debt == null || debt.getDeletedAt() != null || debt.getCollaborationId() != null) return false;
            if (next != null && !previous.equals(next.debtId())) return false;
            if (next != null && next.amount().compareTo(debt.getAmount()) == 0) return true;
            if (payments.hasAllocations(owner, previous)) return false;
            if (next == null) debt.delete(now);
            else debt.update(debt.getMemberId(), debt.getDirection(), next.amount(), debt.getCurrency(),
                    debt.getTitle(), debt.getDueDate(), now);
            debts.flush();
        }
        changes.record(owner, List.of(new SyncChangeCommand(SyncEntityType.DEBT, debt.getId(),
                next == null ? SyncOperation.DELETE : SyncOperation.UPSERT, next == null ? null : mapper.toSyncPayload(debt))));
        return true;
    }
}
