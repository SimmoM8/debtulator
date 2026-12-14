package com.debtulator.backend.payments;

import com.debtulator.backend.sync.SyncPayloads;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

record PaymentInput(UUID memberId, String direction, String currency, BigDecimal amount,
                    BigDecimal credit, LocalDate paidOn, String note, Instant createdAt,
                    List<Allocation> allocations, List<Share> shares, Reverse reverse) {
    record Reverse(UUID debtId, BigDecimal amount) {}

    static List<Share> shares(Object input) {
        if (input == null) return List.of();
        var rows = input instanceof List<?> list ? list : List.of(input);
        return rows.stream().map(PaymentInput::parseShare)
                .sorted(Comparator.comparing(Share::collaborationId)).toList();
    }

    record Share(UUID collaborationId, long agreedRevision) {}

    private static Share parseShare(Object value) {
        if (!(value instanceof Map<?, ?> row) || !row.keySet().equals(Set.of("collaborationId", "agreedRevision"))
                || !(row.get("collaborationId") instanceof String id)
                || !(row.get("agreedRevision") instanceof Number revision)
                || !revision.toString().matches("[1-9][0-9]*")) {
            throw new IllegalArgumentException("Invalid payment agreement.");
        }
        return new Share(UUID.fromString(id), Long.parseLong(revision.toString()));
    }

    record Allocation(UUID debtId, BigDecimal amount, BigDecimal available) {}

    static PaymentInput parse(Map<String, Object> input, Instant originalCreation, int precision) {
        var fields = new HashSet<>(Set.of("memberId", "direction", "currency", "amount",
                "credit", "paidOn", "note", "allocations", "share", "reverse"));
        if (originalCreation == null) fields.add("createdAt");
        SyncPayloads.requireOnlyKeys(input, fields);
        String direction = SyncPayloads.requireString(input, "direction");
        LocalDate paidOn = SyncPayloads.optionalLocalDate(input, "paidOn");
        if (!Set.of("sent", "received").contains(direction) || paidOn == null ||
                !(input.get("allocations") instanceof List<?> parts)) {
            throw new IllegalArgumentException("Invalid payment details.");
        }

        BigDecimal amount = decimal(input.get("amount"), precision);
        BigDecimal credit = decimal(input.get("credit"), precision);
        Reverse reverse = null;
        if (input.containsKey("reverse")) {
            if (!(input.get("reverse") instanceof Map<?, ?> row) || !row.keySet().equals(Set.of("debtId", "amount"))
                    || !(row.get("debtId") instanceof String id) || credit.signum() != 0) {
                throw new IllegalArgumentException("Invalid reverse debt.");
            }
            reverse = new Reverse(UUID.fromString(id), decimal(row.get("amount"), precision));
            if (reverse.amount().signum() <= 0) throw new IllegalArgumentException("Invalid reverse debt amount.");
        }
        BigDecimal total = reverse == null ? credit : reverse.amount();
        var seen = new HashSet<UUID>();
        if (reverse != null) seen.add(reverse.debtId());
        var allocations = new ArrayList<Allocation>();
        for (Object part : parts) {
            if (!(part instanceof Map<?, ?> row) || !row.keySet().equals(Set.of("debtId", "amount", "available"))
                    || !(row.get("debtId") instanceof String id)) {
                throw new IllegalArgumentException("Invalid allocation.");
            }
            UUID debtId = UUID.fromString(id);
            BigDecimal applied = decimal(row.get("amount"), precision);
            if (!seen.add(debtId) || applied.signum() <= 0) {
                throw new IllegalArgumentException("Each debt needs one positive allocation.");
            }
            allocations.add(new Allocation(debtId, applied, decimal(row.get("available"), precision)));
            total = total.add(applied);
        }
        if (amount.signum() <= 0 || total.compareTo(amount) != 0) {
            throw new IllegalArgumentException("Allocations and credit must equal the actual transfer.");
        }
        // All writers acquire debt locks in the same order.
        allocations.sort(Comparator.comparing(Allocation::debtId));
        return new PaymentInput(SyncPayloads.requireUuid(input, "memberId"), direction,
                SyncPayloads.requireString(input, "currency"), amount, credit, paidOn,
                SyncPayloads.requireString(input, "note"),
                originalCreation == null ? SyncPayloads.requireInstant(input, "createdAt") : originalCreation,
                allocations, shares(input.get("share")), reverse);
    }

    private static BigDecimal decimal(Object value, int precision) {
        if (!(value instanceof String text) || !text.matches("[0-9]{1,30}(?:\\.[0-9]{1,8})?")) {
            throw new IllegalArgumentException("Invalid payment amount.");
        }
        BigDecimal result = new BigDecimal(text);
        if (result.stripTrailingZeros().scale() > precision) {
            throw new IllegalArgumentException("Invalid currency precision.");
        }
        return result;
    }
}
