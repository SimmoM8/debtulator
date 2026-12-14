import type { SQLiteDatabase } from "expo-sqlite";

import { createMoney } from "@/src/features/currencies/utils/money";
import { SqliteDebtRepository } from "@/src/features/debts/data/SqliteDebtRepository";
import type { Payment, PaymentDraft } from "@/src/features/payments/model/Payment";

export async function requireIndependentDebt(tx: SQLiteDatabase, owner: string, debtId: string) {
  if (await tx.getFirstAsync(
    "SELECT 1 FROM payments WHERE owner_user_id = ? AND json_extract(reverse_json, '$.debtId') = ?",
    [owner, debtId],
  )) throw new Error("Edit the original payment in Manage payments to change this reverse debt.");
}

// The originating transfer owns this private debt. Its sync mutation also writes the debt.
export async function replaceReverseDebt(
  tx: SQLiteDatabase, owner: string, previous: Payment | null, draft: PaymentDraft | null, now: string,
) {
  const prior = previous?.reverse;
  const next = draft?.reverse;
  if (!prior && !next) return;
  if (prior && next && prior.debtId !== next.debtId) throw new Error("Reverse debt changed.");
  if (prior && next && prior.amount === next.amount) return;
  const repo = new SqliteDebtRepository(tx);
  const old = prior && await repo.getById(owner, prior.debtId);
  if (prior && (!old || old.money.amount !== prior.amount || await tx.getFirstAsync(
    "SELECT 1 FROM payment_allocations WHERE owner_user_id = ? AND debt_id = ?", [owner, prior.debtId],
  ))) throw new Error("Review payments on the reverse debt before changing it.");
  if (next && draft) {
    if (!old && await tx.getFirstAsync("SELECT 1 FROM debts WHERE id = ?", [next.debtId])) {
      throw new Error("This reverse debt already exists.");
    }
    await repo.save({
      id: next.debtId, ownerUserId: owner, memberId: draft.memberId, title: "Overpayment",
      money: createMoney(next.amount, draft.money.currencyCode), dueDate: null,
      direction: draft.direction === "sent" ? "they_owe" : "you_owe",
      createdAt: old?.createdAt ?? now, updatedAt: now, version: (old?.version ?? -1) + 1,
      agreementStatus: "private", collaborationId: null, agreedRevision: null,
    });
  } else if (old) await repo.delete(owner, old.id);
}
