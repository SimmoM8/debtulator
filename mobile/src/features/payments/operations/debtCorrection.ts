import type { SQLiteDatabase } from "expo-sqlite";

import { SqliteCurrencyRepository } from "@/src/features/currencies/data/SqliteCurrencyRepository";
import { addMoney, compareMoney, createMoney, formatMoney, isPositiveMoney, subtractMoney, zeroMoney } from "@/src/features/currencies/utils/money";
import type { Debt } from "@/src/features/debts/model/Debt";
import type { DebtFields } from "@/src/features/debts/model/debtEdit";
import { displayDebtTitle } from "@/src/features/debts/utils/debtDisplay";
import { writePayment } from "@/src/features/payments/data/paymentMutations";
import { requireIndependentDebt } from "@/src/features/payments/data/reverseDebt";
import { candidates, distribute } from "@/src/features/payments/model/distribution";
import { memberLedger, previewPayment } from "@/src/features/payments/model/paymentLedger";
import { disclosure } from "@/src/features/payments/model/sharing";

import { readMemberLedger } from "@/src/features/payments/data/SqlitePaymentRepository";

export type Resolution = "credit" | "redistribute";
export type Correction = { resolution: Resolution; signature: string };

export async function planCorrection(
  db: SQLiteDatabase, owner: string, debt: Debt, next: DebtFields | null, resolution: Resolution,
) {
  await requireIndependentDebt(db, owner, debt.id);
  const same = next && next.direction === debt.direction && next.memberId === debt.memberId &&
    next.money.currencyCode === debt.money.currencyCode;
  if (same && compareMoney(next.money, debt.money) >= 0) return null;
  const { ledger, payments, enabled, member } = await readMemberLedger(db, owner, debt.memberId);
  const code = debt.money.currencyCode;
  const remaining = ledger.remaining.get(debt.id);
  if (!remaining) throw new Error("Debt unavailable.");
  const paid = subtractMoney(debt.money, remaining);
  let excess = same ? subtractMoney(paid, next.money) : paid;
  if (!isPositiveMoney(excess)) return null;
  if (!enabled) throw new Error("Sync this account to correct payments.");
  const currency = await new SqliteCurrencyRepository(db).getByCode(code);
  if (!currency) throw new Error("Unknown currency.");
  const debts = [...ledger.eligible.values()];
  const working = [...payments];
  const corrections = [];
  const lines: string[] = [];
  const shared = [];
  // Release the newest allocations first. Recalculate capacity after each simulated payment.
  for (const [index, payment] of payments.entries()) {
    if (!isPositiveMoney(excess)) break;
    const original = payment.allocations.find(a => a.debtId === debt.id);
    if (!original) continue;
    const applied = createMoney(original.amount, code);
    const release = compareMoney(applied, excess) < 0 ? applied : excess;
    excess = subtractMoney(excess, release);
    const kept = subtractMoney(applied, release);
    const amounts = new Map(payment.allocations.map(a => [a.debtId, createMoney(a.amount, code)]));
    if (isPositiveMoney(kept)) amounts.set(debt.id, kept);
    else amounts.delete(debt.id);

    const available = memberLedger(owner, debt.memberId, debts, working);
    const targets = candidates(available, code, payment.direction).filter(d => d.id !== debt.id);
    const split = distribute(resolution === "redistribute" ? targets : [], release.amount, currency, { method: "automatic" });
    for (const part of split.allocations) {
      const extra = createMoney(part.amount, code);
      amounts.set(part.debtId, addMoney(amounts.get(part.debtId) ?? zeroMoney(code), extra));
      lines.push(`${formatMoney(extra)} → ${displayDebtTitle(ledger.eligible.get(part.debtId)!.title)}`);
    }
    const leftover = createMoney(split.excess, code);
    // Keep an existing reverse debt a single explicit destination.
    const reverse = payment.reverse && { ...payment.reverse,
      amount: addMoney(createMoney(payment.reverse.amount, code), leftover).amount };
    if (isPositiveMoney(leftover)) lines.push(`${formatMoney(leftover)} → ${reverse ? "existing reverse debt" : "credit"}`);
    const changed = {
      ...payment, reverse, credit: reverse ? "0" : addMoney(createMoney(payment.credit, code), leftover).amount,
      allocations: [...amounts].map(([debtId, money]) => ({ debtId, amount: money.amount })),
    };
    const before = memberLedger(owner, debt.memberId, debts, working, payment.id);
    const preview = previewPayment(before, changed, currency);
    const visible = disclosure(before, changed, !!member.linkedUserId);
    shared.push(visible.shares);
    if (visible.shares.length) {
      lines.push(`Request ${formatMoney(visible.shared)} of ${formatMoney(payment.money)}. Outside the request: ${formatMoney(visible.outside)}.`);
    }
    corrections.push({ before: { id: payment.id, version: payment.version }, preview });
    working[index] = changed;
  }
  const signature = JSON.stringify([corrections, member.linkedUserId, shared, lines]);
  return { corrections, lines, signature };
}

export async function correctPayments(
  tx: SQLiteDatabase, owner: string, debt: Debt, next: DebtFields | null, review: Correction | undefined, now: string,
) {
  const plan = await planCorrection(tx, owner, debt, next, review?.resolution ?? "credit");
  if (!plan && !review) return [];
  if (!plan || plan.signature !== review?.signature) throw new Error("Review this debt’s payments before changing it.");
  const changes = [];
  for (const { before, preview } of plan.corrections) {
    const payload = await writePayment(tx, owner, before.id, { action: "save", before, preview }, now, undefined, true);
    changes.push({ ...before, payload });
  }
  return changes;
}
