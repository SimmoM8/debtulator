package com.debtulator.backend.payments;

import com.debtulator.backend.agreements.AgreementException;
import com.debtulator.backend.agreements.AgreementRepository;
import com.debtulator.backend.agreements.AgreementRequest;
import com.debtulator.backend.agreements.DebtCollaboration;
import com.debtulator.backend.agreements.DebtCollaborationRepository;
import com.debtulator.backend.debts.Debt;
import com.debtulator.backend.debts.DebtRepository;
import com.debtulator.backend.sync.SyncChangeCommand;
import com.debtulator.backend.sync.SyncChangeWriter;
import com.debtulator.backend.sync.SyncEntityType;
import com.debtulator.backend.sync.SyncOperation;
import com.debtulator.backend.sync.SyncPayloads;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class PaymentAgreements {
    private final PaymentRepository payments;
    private final AgreementRepository agreements;
    private final DebtCollaborationRepository collaborations;
    private final DebtRepository debts;
    private final SyncChangeWriter changes;
    @Value("${debtulator.payments.enabled:false}")
    private boolean enabled;

    // Share only the explicitly reviewed revisions. A single stale item invalidates the whole proposal.
    AgreementRequest build(UUID owner, UUID id, long version, PaymentInput input, Instant now) {
        var previous = payments.link(owner, id);
        if (input == null || input.shares().isEmpty()) {
            return previous == null ? null : cancellation(owner, id, version, previous, now);
        }
        var amounts = new HashMap<UUID, BigDecimal>();
        input.allocations().forEach(a -> amounts.put(a.debtId(), a.amount()));
        var lines = new ArrayList<Map<String, Object>>();
        BigDecimal sum = BigDecimal.ZERO;
        DebtCollaboration first = null;
        for (var share : input.shares()) {
            var pair = collaborations.findByIdForUpdate(share.collaborationId()).orElse(null);
            if (!eligible(pair, owner) || pair.agreedRevision() != share.agreedRevision()) return null;
            if (first == null) first = pair;
            if (!pair.otherUserId(owner).equals(first.otherUserId(owner))) return null;
            var applied = amounts.remove(pair.debtIdFor(owner));
            if (applied == null) return null;
            lines.add(Map.of("title", pair.agreedTitle(), "amount", amount(applied),
                    "collaborationId", pair.id().toString(), "agreedRevision", pair.agreedRevision()));
            sum = sum.add(applied);
        }
        Map<String, Object> payload = new HashMap<>();
        payload.put("title", lines.size() == 1 ? first.agreedTitle() : lines.size() + " shared debts");
        payload.put("currency", first.agreedCurrency());
        payload.put("direction", direction(first, owner));
        payload.put("amount", amount(sum));
        payload.put("paidOn", input.paidOn().toString());
        payload.put("allocations", lines);
        if (sum.compareTo(input.amount()) != 0) {
            payload.put("total", amount(input.amount()));
            payload.put("outside", amount(input.amount().subtract(sum)));
        }
        return request(owner, id, version, first, previous == null ? "create" : "update", payload, now);
    }

    private AgreementRequest cancellation(UUID owner, UUID id, long version, PaymentRepository.Link link, Instant now) {
        var pair = collaborations.findByIdForUpdate(link.collaborationId()).orElse(null);
        if (!eligible(pair, owner)) return null;
        var payload = new HashMap<String, Object>();
        if (link.payload() != null) payload.putAll(link.payload());
        payload.putIfAbsent("title", pair.agreedTitle());
        payload.put("currency", pair.agreedCurrency());
        payload.put("amount", amount(link.amount()));
        payload.put("paidOn", link.paidOn().toString());
        payload.put("direction", direction(pair, owner));
        return request(owner, id, version, pair, "delete", payload, now);
    }

    private AgreementRequest request(UUID owner, UUID id, long version, DebtCollaboration pair, String action,
                                     Map<String, Object> payload, Instant now) {
        return new AgreementRequest(UUID.randomUUID(), owner, pair.otherUserId(owner), "payment", id,
                version, pair.id(), pair.agreedRevision(), action, payload, "pending", now, null);
    }

    private boolean eligible(DebtCollaboration pair, UUID owner) {
        return pair != null && !pair.agreedDeleted() &&
                (owner.equals(pair.firstUserId()) || owner.equals(pair.secondUserId())) &&
                agreedDebt(pair, owner) != null && agreedDebt(pair, pair.otherUserId(owner)) != null;
    }

    private String amount(BigDecimal value) {
        return value.stripTrailingZeros().toPlainString();
    }

    private record Line(UUID collaboration, long revision, BigDecimal amount) {}

    private List<Line> lines(AgreementRequest request) {
        if (!(request.payload().get("allocations") instanceof List<?> rows)) {
            return List.of(new Line(request.collaborationId(), request.baseAgreedRevision(),
                    SyncPayloads.requireDecimalString(request.payload(), "amount")));
        }
        var result = new ArrayList<Line>();
        for (var item : rows) {
            if (!(item instanceof Map<?, ?> row)) throw stale();
            result.add(new Line(UUID.fromString((String) row.get("collaborationId")),
                    ((Number) row.get("agreedRevision")).longValue(), new BigDecimal((String) row.get("amount"))));
        }
        return result;
    }

    public void apply(AgreementRequest request, Instant now, UUID match) {
        if (!enabled) throw stale();
        UUID owner = request.requesterUserId();
        UUID target = request.targetUserId();
        UUID id = request.entityId();
        boolean deleting = "delete".equals(request.action());
        boolean creating = "create".equals(request.action());
        var source = payments.lock(owner, id).orElseThrow(this::stale);
        var link = payments.link(owner, id);
        if (source.version() != request.entityVersion() || (!deleting && source.deleted())
                || creating != (link == null) || (match != null && !creating)) throw stale();

        UUID targetId = match != null ? match : link != null && link.counterpart() != null ? link.counterpart() : id;
        var current = payments.lock(target, targetId).orElse(null);
        var accepted = payments.link(target, targetId);
        if (creating) {
            if (accepted != null || (current == null) != (match == null)) throw stale();
        } else if (current == null || accepted == null || current.version() != accepted.version() ||
                (accepted.counterpart() != null && !accepted.counterpart().equals(id)) ||
                current.amount().compareTo(accepted.amount()) != 0) {
            // Do not replace a recipient's independent changes or their private remainder.
            throw stale();
        }
        if (current != null && (current.deleted() || current.reverse() != null || current.credit().signum() != 0)) throw stale();

        long version = current == null ? 0 : current.version() + 1;
        var allocations = new ArrayList<PaymentInput.Allocation>();
        var debtsSeen = new HashSet<UUID>();
        var amount = SyncPayloads.requireDecimalString(request.payload(), "amount");
        var paidOn = SyncPayloads.optionalLocalDate(request.payload(), "paidOn");
        String currency = SyncPayloads.requireString(request.payload(), "currency");
        String direction = "you_owe".equals(request.payload().get("direction")) ? "received" : "sent";
        UUID member = agreements.findLinkedMemberId(target, owner).orElseThrow(this::stale);
        BigDecimal total = BigDecimal.ZERO;
        for (var line : lines(request)) {
            var pair = collaborations.findByIdForUpdate(line.collaboration()).orElseThrow(this::stale);
            if (pair.agreedDeleted() || !pair.otherUserId(owner).equals(target)
                    || (!deleting && (pair.agreedRevision() != line.revision() || agreedDebt(pair, owner) == null))) throw stale();
            var debt = agreedDebt(pair, target);
            if (debt == null || !debtsSeen.add(debt.getId()) || !debt.getMemberId().equals(member)
                    || !currency.equals(debt.getCurrency()) || !direction(pair, owner).equals(request.payload().get("direction"))) throw stale();
            var available = debt.getAmount().subtract(payments.alreadyApplied(target, debt.getId(), targetId));
            if (line.amount().compareTo(available) > 0) throw stale();
            allocations.add(new PaymentInput.Allocation(debt.getId(), line.amount(), available));
            total = total.add(line.amount());
        }
        if (total.compareTo(amount) != 0) throw stale();
        if (deleting) {
            payments.delete(target, targetId, version, now);
            changes.record(target, List.of(new SyncChangeCommand(SyncEntityType.PAYMENT, targetId, SyncOperation.DELETE, null)));
            payments.unlink(owner, id, target, targetId);
            return;
        }
        if (match != null) {
            var split = payments.split(target, match);
            if (!current.member().equals(member) || !current.paidOn().equals(paidOn) || !current.currency().equals(currency)
                    || !current.direction().equals(direction) || current.amount().compareTo(amount) != 0
                    || split.size() != allocations.size() || allocations.stream().anyMatch(a ->
                    !split.containsKey(a.debtId()) || split.get(a.debtId()).compareTo(a.amount()) != 0)) throw stale();
            version = current.version();
        } else {
            var input = new PaymentInput(member, direction, currency, amount, BigDecimal.ZERO, paidOn,
                    current == null ? "" : current.note(), current == null ? now : current.createdAt(),
                    allocations, List.of(), null);
            var snapshot = payments.save(target, targetId, input, version, now);
            changes.record(target, List.of(new SyncChangeCommand(SyncEntityType.PAYMENT, targetId, SyncOperation.UPSERT, snapshot)));
        }
        payments.remember(owner, id, request.collaborationId(), source.version(), amount, paidOn, targetId, request.payload());
        payments.remember(target, targetId, request.collaborationId(), version, amount, paidOn, id, request.payload());
    }

    private Debt agreedDebt(DebtCollaboration pair, UUID owner) {
        var member = agreements.findLinkedMemberId(owner, pair.otherUserId(owner)).orElse(null);
        return debts.findForUpdate(pair.debtIdFor(owner), owner)
                .filter(d -> d.getDeletedAt() == null && d.getMemberId().equals(member)
                        && "agreed".equals(d.getAgreementStatus()) && pair.id().equals(d.getCollaborationId())
                        && direction(pair, owner).equals(d.getDirection()) && pair.agreedCurrency().equals(d.getCurrency())
                        && d.getAmount().compareTo(pair.agreedAmount()) == 0)
                .orElse(null);
    }

    private String direction(DebtCollaboration pair, UUID owner) {
        return pair.agreedDebtorUserId().equals(owner) ? "you_owe" : "they_owe";
    }

    private AgreementException stale() {
        return new AgreementException(AgreementException.Reason.STALE_PROPOSAL,
                "This payment or debt changed. Review the current balances and split before accepting.");
    }
}
