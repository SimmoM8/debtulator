import type { SQLiteDatabase } from "expo-sqlite";

import { SqliteCurrencyRepository } from "@/src/features/currencies/data/SqliteCurrencyRepository";
import { SqliteMemberRepository } from "@/src/features/members/data/SqliteMemberRepository";
import { SqliteDebtRepository } from "@/src/features/debts/data/SqliteDebtRepository";
import type { Payment } from "@/src/features/payments/model/Payment";
import { memberLedger, outstandingAmounts, validatePayment } from "@/src/features/payments/model/paymentLedger";

type Row = Omit<Payment, "allocations" | "money"> & {
  allocations: string;
  reverseJson: string | null;
  amount: string;
  currency: string;
};

const selectPayments = `
  SELECT p.reverse_json AS reverseJson, p.id, p.owner_user_id AS ownerUserId, p.member_id AS memberId, p.direction,
    p.amount, p.currency_code AS currency, p.paid_on AS paidOn, p.credit, p.note,
    p.created_at AS createdAt, p.updated_at AS updatedAt, p.version,
    (SELECT json_group_array(json_object('debtId', a.debt_id, 'amount', a.amount))
     FROM payment_allocations a
     WHERE a.owner_user_id = p.owner_user_id AND a.payment_id = p.id) AS allocations
  FROM payments p WHERE p.owner_user_id = ?`;

function mapRow({ allocations, amount, currency, reverseJson, ...row }: Row): Payment {
  return { ...row, reverse: reverseJson ? JSON.parse(reverseJson) : undefined, money: { amount, currencyCode: currency }, allocations: JSON.parse(allocations) };
}

/** All writes run on the caller's transaction, including during sync. */
export class SqlitePaymentRepository {
  constructor(private readonly db: SQLiteDatabase) {}

  async getById(owner: string, id: string) {
    const row = await this.db.getFirstAsync<Row>(selectPayments + " AND p.id = ?", [owner, id]);
    return row && mapRow(row);
  }

  async getForMember(owner: string, member: string) {
    const rows = await this.db.getAllAsync<Row>(
      selectPayments + " AND p.member_id = ? ORDER BY p.paid_on DESC, p.created_at DESC, p.id", [owner, member],
    );
    return rows.map(mapRow);
  }

  async getForDebt(owner: string, debtId: string) {
    const rows = await this.db.getAllAsync<Row>(
      selectPayments + ` AND EXISTS (
        SELECT 1 FROM payment_allocations a
        WHERE a.owner_user_id = p.owner_user_id AND a.payment_id = p.id AND a.debt_id = ?
      ) ORDER BY p.paid_on DESC, p.created_at DESC`, [owner, debtId],
    );
    return rows.map(mapRow);
  }

  async ledger(owner: string, member: string, excludePaymentId?: string) {
    return (await readMemberLedger(this.db, owner, member, excludePaymentId)).ledger;
  }

  async debtsWithBalances(owner: string) {
    const debts = await new SqliteDebtRepository(this.db).getAllByOwner(owner);
    const rows = await this.db.getAllAsync<Row>(selectPayments, [owner]);
    const { remaining } = outstandingAmounts(debts, rows.map(mapRow));
    return debts.map(debt => ({ ...debt, remaining: remaining.get(debt.id) }));
  }

  async validateBalances(owner: string) {
    const rows = await this.db.getAllAsync<Row>(selectPayments, [owner]);
    if (!rows.length) return;
    const payments = rows.map(mapRow);
    const debts = await new SqliteDebtRepository(this.db).getAllByOwner(owner);
    outstandingAmounts(debts, payments);
  }

  // An old page can echo an earlier offline revision after a newer edit or
  // deletion was already acknowledged. Never resurrect that split.
  async applyIncoming(payment: Payment) {
    const newer = await this.db.getFirstAsync(
      `SELECT 1 FROM payment_revisions
       WHERE owner_user_id = ? AND payment_id = ? AND version > ? LIMIT 1`,
      [payment.ownerUserId, payment.id, payment.version],
    );
    if (!newer) await this.save(payment);
  }

  async save(payment: Payment) {
    const { ownerUserId: owner, id, memberId, money, version } = payment;
    const currency = await new SqliteCurrencyRepository(this.db).getByCode(money.currencyCode);
    if (!currency) throw new Error("Unknown payment currency.");
    validatePayment(payment, currency);
    await this.db.runAsync(
      `INSERT INTO payments (owner_user_id, id, member_id, direction, currency_code,
        amount, credit, paid_on, note, created_at, updated_at, version, reverse_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(owner_user_id, id) DO UPDATE SET
         member_id = excluded.member_id, direction = excluded.direction,
         currency_code = excluded.currency_code, amount = excluded.amount, credit = excluded.credit,
         paid_on = excluded.paid_on, note = excluded.note,
         updated_at = excluded.updated_at, version = excluded.version, reverse_json = excluded.reverse_json`,
      [owner, id, memberId, payment.direction, money.currencyCode, money.amount, payment.credit,
        payment.paidOn, payment.note, payment.createdAt, payment.updatedAt, version, payment.reverse ? JSON.stringify(payment.reverse) : null],
    );
    await this.db.runAsync("DELETE FROM payment_allocations WHERE owner_user_id = ? AND payment_id = ?",
      [owner, id]);
    for (const part of payment.allocations) {
      await this.db.runAsync(
        "INSERT INTO payment_allocations (owner_user_id, payment_id, debt_id, amount) VALUES (?, ?, ?, ?)",
        [owner, id, part.debtId, part.amount],
      );
    }
    await this.record(payment, false);
  }

  async delete(owner: string, id: string, now: string) {
    const before = await this.getById(owner, id);
    if (!before) return;
    await this.record({ ...before, updatedAt: now, version: before.version + 1 }, true);
    await this.db.runAsync("DELETE FROM payment_allocations WHERE owner_user_id = ? AND payment_id = ?",
      [owner, id]);
    await this.db.runAsync("DELETE FROM payments WHERE owner_user_id = ? AND id = ?", [owner, id]);
  }

  private async record(payment: Payment, deleted: boolean) {
    await this.db.runAsync(
      `INSERT INTO payment_revisions
        (owner_user_id, payment_id, version, recorded_at, snapshot, deleted)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(owner_user_id, payment_id, version) DO NOTHING`,
      [payment.ownerUserId, payment.id, payment.version, payment.updatedAt,
        JSON.stringify(payment), deleted ? 1 : 0],
    );
  }
}

export async function readMemberLedger(db: SQLiteDatabase, owner: string, memberId: string, exclude?: string) {
  const member = await new SqliteMemberRepository(db).getById(owner, memberId);
  if (!member) throw new Error("Member unavailable.");
  const enabled = !!await db.getFirstAsync(
    "SELECT 1 FROM sync_state WHERE owner_user_id = ? AND payments_enabled = 1", [owner],
  );
  const debts = await new SqliteDebtRepository(db).getAllByOwner(owner, memberId);
  const payments = await new SqlitePaymentRepository(db).getForMember(owner, memberId);
  const ledger = memberLedger(owner, memberId, debts, payments, exclude);
  return { ledger, payments, enabled, member };
}

export type MemberLedgerData = Awaited<ReturnType<typeof readMemberLedger>>;
