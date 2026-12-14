package com.debtulator.backend.sync;

import com.debtulator.backend.debts.DebtRepository;
import com.debtulator.backend.payments.PaymentRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/** One outbox mutation and one transaction, even if several transfers release allocations. */
@Component
@RequiredArgsConstructor
class DebtCorrectionHandler {
    private final DebtRepository debts;
    private final PaymentRepository payments;
    private final SyncEntityHandlerRegistry handlers;

    SyncHandlerResult apply(UUID owner, SyncMutationCommand command) {
        try {
            var fields = new HashMap<>(command.payload());
            if (!(fields.remove("paymentCorrections") instanceof List<?> corrections)
                    || corrections.isEmpty() || command.baseVersion() == null) return invalid();
            boolean delete = Boolean.TRUE.equals(fields.remove("removeDebt"));
            if (delete && !fields.isEmpty()) return invalid();
            var debt = debts.findForUpdate(command.entityId(), owner).orElse(null);
            if (debt == null || debt.getDeletedAt() != null || !command.baseVersion().equals(debt.getVersion())) {
                return SyncHandlerResult.conflict(debt == null ? null : debt.getVersion(),
                        SyncErrorCode.VERSION_CONFLICT, "Review the changed debt.");
            }
            var seen = new HashSet<UUID>();
            for (var item : corrections) {
                if (!(item instanceof Map<?, ?> row) || !row.keySet().equals(Set.of("id", "version", "payload"))
                        || !(row.get("id") instanceof String key) || !(row.get("version") instanceof Number version)
                        || !version.toString().matches("[0-9]+") || !(row.get("payload") instanceof Map<?, ?> payload)) {
                    return invalid();
                }
                UUID id = UUID.fromString(key);
                if (!seen.add(id) || !payments.appliedTo(owner, id, debt.getId())) return invalid();
                Map<String, Object> input = new HashMap<>();
                for (var entry : payload.entrySet()) {
                    if (!(entry.getKey() instanceof String name)) return invalid();
                    input.put(name, entry.getValue());
                }
                var payment = new SyncMutationCommand(command.id(), SyncEntityType.PAYMENT, id,
                        SyncOperation.UPSERT, Long.parseLong(version.toString()), input);
                var result = handlers.get(SyncEntityType.PAYMENT).applyMutation(owner, payment);
                if (result.status() != SyncMutationStatus.APPLIED) {
                    return SyncHandlerResult.conflict(debt.getVersion(), SyncErrorCode.VERSION_CONFLICT,
                            "A payment changed. Review the entire correction.");
                }
            }
            return handlers.get(SyncEntityType.DEBT).applyMutation(owner,
                    new SyncMutationCommand(command.id(), SyncEntityType.DEBT, debt.getId(),
                            delete ? SyncOperation.DELETE : SyncOperation.UPSERT,
                            command.baseVersion(), delete ? null : fields));
        } catch (IllegalArgumentException ex) {
            return invalid();
        }
    }

    private SyncHandlerResult invalid() {
        return SyncHandlerResult.rejected(SyncErrorCode.INVALID_PAYLOAD, "Invalid debt correction.");
    }
}
