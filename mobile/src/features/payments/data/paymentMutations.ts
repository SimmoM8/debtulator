import * as Crypto from "expo-crypto";
import type { SQLiteDatabase } from "expo-sqlite";

import { emitDataChanged } from "@/src/data/sqlite/dataChanges";
import { SqliteSyncStore } from "@/src/data/sync/SqliteSyncStore";
import { requestSync } from "@/src/data/sync/syncSignal";
import { SqliteCurrencyRepository } from "@/src/features/currencies/data/SqliteCurrencyRepository";
import type { PaymentDraft } from "@/src/features/payments/model/Payment";
import { previewPayment } from "@/src/features/payments/model/paymentLedger";
import { disclosure } from "@/src/features/payments/model/sharing";
import type { PaymentFormData } from "@/src/features/payments/operations/loadPaymentForm";

import { replaceReverseDebt } from "./reverseDebt";
import { SqlitePaymentRepository, readMemberLedger } from "./SqlitePaymentRepository";

type Prior = { id: string; version: number };
export type PaymentChange =
  | { action: "save"; before: Prior | null; preview: ReturnType<typeof previewPayment> }
  | { action: "delete"; before: Prior };

function fingerprint({ member, ledger, payments }: Awaited<ReturnType<typeof readMemberLedger>>) {
  return JSON.stringify([member.linkedUserId, member.displayName,
    [...ledger.eligible.values()].map(d => [d.id, d.updatedAt, d.direction, d.money.amount, d.agreementStatus,
      d.collaborationId, d.agreedRevision, ledger.remaining.get(d.id)?.amount]).sort(),
    payments.map(p => [p.id, p.version]).sort()]);
}

// Debt corrections use this same write inside the debt transaction, with one combined outbox entry.
export async function writePayment(
  tx: SQLiteDatabase, owner: string, id: string, change: PaymentChange, now: string, form?: PaymentFormData, reviewedCorrection = false,
) {
  const repository = new SqlitePaymentRepository(tx);
  const current = await repository.getById(owner, id);
  if (current?.version !== change.before?.version) throw new Error("This payment changed. Review it again.");
  const memberId = change.action === "save" ? change.preview.memberId : current!.memberId;
  const data = await readMemberLedger(tx, owner, memberId, id);
  if (form && (!data.enabled || fingerprint(data) !== fingerprint(form))) {
    throw new Error("The debt changed. Reopen this form to review the latest balance.");
  }
  if (change.action === "delete") {
    await replaceReverseDebt(tx, owner, current, null, now);
    await repository.delete(owner, id, now);
    return null;
  }

  const { owner: reviewedOwner, allocations, ...fields } = change.preview;
  if (reviewedOwner !== owner || (current && (current.memberId !== memberId ||
      current.direction !== fields.direction || current.money.currencyCode !== fields.money.currencyCode))) {
    throw new Error("Review this payment in the original account and currency.");
  }
  const draft: PaymentDraft = {
    ...fields, allocations: allocations.map(({ debtId, amount }) => ({ debtId, amount })),
  };
  const currency = await new SqliteCurrencyRepository(tx).getByCode(draft.money.currencyCode);
  if (!currency?.enabled) throw new Error("Unavailable currency.");
  const split = previewPayment(data.ledger, draft, currency).allocations;
  if (split.some((part, index) => part.available !== allocations[index].available)) {
    throw new Error("The balances changed. Review the split again.");
  }
  // An unreviewed private write must never opt into sharing at sync time.
  const { shares } = disclosure(data.ledger, draft, (!!form || reviewedCorrection) && !!data.member.linkedUserId);
  const createdAt = current?.createdAt ?? now;
  await replaceReverseDebt(tx, owner, current, draft, now);
  await repository.save({
    ...draft, id, ownerUserId: owner, createdAt, updatedAt: now, version: (current?.version ?? -1) + 1,
  });
  return {
    memberId, direction: draft.direction, amount: draft.money.amount,
    currency: draft.money.currencyCode, paidOn: draft.paidOn, note: draft.note,
    credit: draft.credit, reverse: draft.reverse,
    allocations: split.map(({ debtId, amount, available }) => ({ debtId, amount, available })),
    ...(!current && { createdAt }), ...(shares.length && { share: shares }),
  };
}

export async function commitPayment(
  db: SQLiteDatabase, owner: string, change: PaymentChange, form?: PaymentFormData,
) {
  const id = change.before?.id ?? Crypto.randomUUID();
  await db.withExclusiveTransactionAsync(async tx => {
    const now = new Date().toISOString();
    const payload = await writePayment(tx, owner, id, change, now, form);
    await new SqliteSyncStore(tx).enqueue({
      id: Crypto.randomUUID(), ownerUserId: owner, entityType: "payment", entityId: id,
      operation: change.action === "delete" ? "delete" : "upsert",
      baseVersion: change.before?.version ?? null, payload, createdAt: now,
    });
  });
  emitDataChanged("payments", "debts", "members");
  requestSync();
  return id;
}
