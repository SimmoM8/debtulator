package com.debtulator.backend.payments;

import com.debtulator.backend.sync.dto.SyncBootstrapItem;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

@Repository
@RequiredArgsConstructor
public class PaymentRepository {
    private static final TypeReference<Map<String, Object>> SNAPSHOT = new TypeReference<>() {};
    private final JdbcTemplate jdbc;
    private final ObjectMapper json;

    record Current(long version, Instant createdAt, boolean deleted, String note, UUID member,
                   String currency, String direction, UUID reverse, BigDecimal amount, LocalDate paidOn, BigDecimal credit) {}

    Optional<Current> lock(UUID owner, UUID id) {
        return jdbc.query("""
                select version, created_at, deleted_at, note, member_id, currency, direction, reverse_debt_id,
                       amount, paid_on, credit from public.payments
                where owner_user_id = ? and id = ? for update
                """, (rs, i) -> new Current(rs.getLong(1), rs.getTimestamp(2).toInstant(),
                rs.getTimestamp(3) != null, rs.getString(4), rs.getObject(5, UUID.class), rs.getString(6),
                rs.getString(7), rs.getObject(8, UUID.class), rs.getBigDecimal(9), rs.getObject(10, LocalDate.class),
                rs.getBigDecimal(11)), owner, id).stream().findFirst();
    }

    record Link(UUID collaborationId, long version, BigDecimal amount, LocalDate paidOn, UUID counterpart,
                Map<String, Object> payload) {}

    Link link(UUID owner, UUID id) {
        return jdbc.query("""
                select collaboration_id, agreed_version, agreed_amount, paid_on, counterpart_payment_id, agreed_payload
                from public.payment_agreements where owner_user_id = ? and payment_id = ?
                """, (rs, i) -> new Link(rs.getObject(1, UUID.class), rs.getLong(2),
                rs.getBigDecimal(3), rs.getObject(4, LocalDate.class), rs.getObject(5, UUID.class),
                rs.getString(6) == null ? null : json.readValue(rs.getString(6), SNAPSHOT)), owner, id).stream().findFirst().orElse(null);
    }

    void remember(UUID owner, UUID id, UUID collaboration, long version, BigDecimal amount, LocalDate date,
                  UUID counterpart, Map<String, Object> payload) {
        jdbc.update("""
                insert into public.payment_agreements
                    (owner_user_id, payment_id, collaboration_id, agreed_version, agreed_amount, paid_on,
                     counterpart_payment_id, agreed_payload)
                values (?, ?, ?, ?, ?, ?, ?, cast(? as jsonb))
                on conflict (owner_user_id, payment_id) do update set
                    agreed_version = excluded.agreed_version, agreed_amount = excluded.agreed_amount,
                    paid_on = excluded.paid_on, collaboration_id = excluded.collaboration_id,
                    counterpart_payment_id = excluded.counterpart_payment_id, agreed_payload = excluded.agreed_payload
                """, owner, id, collaboration, version, amount, date, counterpart, json.writeValueAsString(payload));
    }

    void unlink(UUID owner, UUID id, UUID target, UUID targetId) {
        jdbc.update("""
                delete from public.payment_agreements
                where (owner_user_id = ? and payment_id = ?) or (owner_user_id = ? and payment_id = ?)
                """, owner, id, target, targetId);
    }

    public boolean isReverseDebt(UUID owner, UUID debtId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                select exists(select 1 from public.payments where owner_user_id = ? and reverse_debt_id = ?)
                """, Boolean.class, owner, debtId));
    }

    Map<UUID, BigDecimal> split(UUID owner, UUID id) {
        var result = new HashMap<UUID, BigDecimal>();
        jdbc.query("select debt_id, amount from public.payment_allocations where owner_user_id = ? and payment_id = ?",
                rs -> { result.put(rs.getObject(1, UUID.class), rs.getBigDecimal(2)); }, owner, id);
        return result;
    }

    public boolean hasPayments(UUID owner) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                select exists(select 1 from public.payments where owner_user_id = ?)
                """, Boolean.class, owner));
    }

    public boolean involvesMember(UUID owner, UUID member) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                select exists(select 1 from public.payments
                where owner_user_id = ? and member_id = ? and deleted_at is null)
                """, Boolean.class, owner, member));
    }

    public boolean appliedTo(UUID owner, UUID id, UUID debt) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                select exists(select 1 from public.payment_allocations
                where owner_user_id = ? and payment_id = ? and debt_id = ?)
                """, Boolean.class, owner, id, debt));
    }

    public boolean exceeds(UUID owner, UUID debt, BigDecimal amount) {
        return alreadyApplied(owner, debt, null).compareTo(amount) > 0;
    }

    public boolean hasAllocations(UUID owner, UUID debt) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                select exists(select 1 from public.payment_allocations where owner_user_id = ? and debt_id = ?)
                """, Boolean.class, owner, debt));
    }

    BigDecimal alreadyApplied(UUID owner, UUID debt, UUID excluding) {
        return jdbc.queryForObject("""
                select coalesce(sum(amount), 0) from public.payment_allocations
                where owner_user_id = ? and debt_id = ? and payment_id is distinct from ?
                """, BigDecimal.class, owner, debt, excluding);
    }

    Map<String, Object> save(UUID owner, UUID id, PaymentInput input, long version, Instant now) {
        int written = jdbc.update("""
                insert into public.payments (owner_user_id, id, member_id, direction, amount,
                    credit, currency, paid_on, note, created_at, updated_at, version, reverse_debt_id)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                on conflict (owner_user_id, id) do update set
                    member_id = excluded.member_id, direction = excluded.direction,
                    amount = excluded.amount, credit = excluded.credit, currency = excluded.currency,
                    paid_on = excluded.paid_on, note = excluded.note,
                    updated_at = excluded.updated_at, version = excluded.version, reverse_debt_id = excluded.reverse_debt_id
                where payments.version = excluded.version - 1 and payments.deleted_at is null
                """, owner, id, input.memberId(), input.direction(), input.amount(),
                input.credit(), input.currency(), input.paidOn(), input.note(),
                Timestamp.from(input.createdAt()), Timestamp.from(now), version, input.reverse() == null ? null : input.reverse().debtId());
        if (written != 1) throw new IllegalStateException("Concurrent payment creation. Retry with the same ID.");
        clearSplit(owner, id);
        for (var part : input.allocations()) {
            jdbc.update("""
                    insert into public.payment_allocations (owner_user_id, payment_id, debt_id, amount)
                    values (?, ?, ?, ?)
                    """, owner, id, part.debtId(), part.amount());
        }
        var snapshot = new HashMap<>(Map.<String, Object>ofEntries(
                Map.entry("id", id.toString()), Map.entry("ownerUserId", owner.toString()),
                Map.entry("version", version), Map.entry("memberId", input.memberId().toString()),
                Map.entry("direction", input.direction()), Map.entry("currency", input.currency()),
                Map.entry("amount", input.amount().toPlainString()), Map.entry("credit", input.credit().toPlainString()),
                Map.entry("paidOn", input.paidOn().toString()), Map.entry("note", input.note()),
                Map.entry("createdAt", input.createdAt().toString()), Map.entry("updatedAt", now.toString()),
                Map.entry("allocations", input.allocations().stream().map(part ->
                        Map.of("debtId", part.debtId().toString(), "amount", part.amount().toPlainString())).toList())));
        if (input.reverse() != null) snapshot.put("reverse", Map.of(
                "debtId", input.reverse().debtId().toString(), "amount", input.reverse().amount().toPlainString()));
        jdbc.update("""
                insert into public.payment_revisions
                    (owner_user_id, payment_id, version, recorded_at, deleted, snapshot)
                values (?, ?, ?, ?, false, cast(? as jsonb))
                """, owner, id, version, Timestamp.from(now), json.writeValueAsString(snapshot));
        return snapshot;
    }

    void delete(UUID owner, UUID id, long version, Instant now) {
        jdbc.update("""
                update public.payments set version = ?, deleted_at = ?, updated_at = ?
                where owner_user_id = ? and id = ?
                """, version, Timestamp.from(now), Timestamp.from(now), owner, id);
        jdbc.update("""
                insert into public.payment_revisions
                    (owner_user_id, payment_id, version, recorded_at, deleted, snapshot)
                select owner_user_id, payment_id, version + 1, ?, true,
                    snapshot || jsonb_build_object('version', version + 1, 'updatedAt', cast(? as text))
                from public.payment_revisions where owner_user_id = ? and payment_id = ? and version = ?
                """, Timestamp.from(now), now.toString(), owner, id, version - 1);
        clearSplit(owner, id);
    }

    private void clearSplit(UUID owner, UUID id) {
        jdbc.update("delete from public.payment_allocations where owner_user_id = ? and payment_id = ?", owner, id);
    }

    List<SyncBootstrapItem> page(UUID owner, UUID after, int limit) {
        return jdbc.query("""
                select p.id, p.version, r.snapshot from public.payments p
                join public.payment_revisions r on r.owner_user_id = p.owner_user_id
                    and r.payment_id = p.id and r.version = p.version
                where p.owner_user_id = ? and p.deleted_at is null
                  and (cast(? as uuid) is null or p.id > ?)
                order by p.id limit ?
                """, (rs, i) -> new SyncBootstrapItem(rs.getObject(1, UUID.class), rs.getLong(2),
                json.readValue(rs.getString(3), SNAPSHOT)), owner, after, after, limit);
    }
}
