import * as Crypto from "expo-crypto";
import type { SQLiteDatabase } from "expo-sqlite";

import { SqliteCurrencyRepository } from "@/src/features/currencies/data/SqliteCurrencyRepository";
import { SqliteDebtRepository } from "@/src/features/debts/data/SqliteDebtRepository";
import { syncPayloadToDebt } from "@/src/features/debts/utils/debtMapper";
import { SqliteMemberRepository } from "@/src/features/members/data/SqliteMemberRepository";
import { syncPayloadToPayment } from "@/src/features/payments/data/paymentMapper";
import type { Payment } from "@/src/features/payments/model/Payment";
import { memberLedger, previewPayment } from "@/src/features/payments/model/paymentLedger";
import { disclosure, possibleDuplicate } from "@/src/features/payments/model/sharing";

import type { BackendSyncGateway } from "./BackendSyncGateway";
import { getCompleteBootstrap } from "./bootstrapItems";
import { affectedChanges, unsentRevisions } from "./paymentRecoveryQueue";
import { SqliteSyncStore } from "./SqliteSyncStore";
import type { SyncMutation } from "./syncTypes";

type Remote = Pick<BackendSyncGateway, "getProfile" | "startBootstrap" | "getBootstrapPage" | "getChangesAfter">;
const changed = "The ledger changed. Reload and compare again.";

async function readServer(remote: Remote, owner: string) {
  const start = await remote.startBootstrap();
  if ((await remote.getProfile()).userId !== owner ||
      !start.entityTypes.includes("payment") || !start.entityTypes.includes("debt")) {
    throw new Error("Cannot verify this account’s payment records.");
  }
  const [debts, payments] = await Promise.all([
    getCompleteBootstrap(remote, "debt"), getCompleteBootstrap(remote, "payment"),
  ]);
  // The bootstrap cursor is global. Only this owner's changes can stale the comparison.
  const after = await remote.getChangesAfter(start.cursor);
  if (after.changes.length || after.hasMore) throw new Error(changed);
  for (const { entityId, version, payload } of [...debts, ...payments]) {
    if (payload.ownerUserId !== owner || payload.id !== entityId || payload.version !== version) {
      throw new Error("Cannot verify the server records.");
    }
  }
  return {
    enabled: after.paymentsEnabled === true,
    debts: debts.map(row => syncPayloadToDebt(row.payload)),
    payments: payments.map(row => syncPayloadToPayment(row.payload)),
  };
}

function describe(payment: Payment, titles: Map<string, string>) {
  return [
    `${payment.direction} ${payment.money.amount} ${payment.money.currencyCode} · ${payment.paidOn}`,
    ...payment.allocations.map(part => `${titles.get(part.debtId) || part.debtId} · ${part.amount}`),
    payment.credit !== "0" && `Credit · ${payment.credit}`,
    payment.reverse && `Reverse debt · ${payment.reverse.amount}`,
    payment.note,
  ].filter(Boolean).join("\n");
}

// Only re-quote capacity. Never change recipients, consent, amounts or a newer payment.
async function quote(db: SQLiteDatabase, change: SyncMutation, local: Payment,
  server: Awaited<ReturnType<typeof readServer>>, ledger: ReturnType<typeof memberLedger>,
) {
  const current = server.payments.find(p => p.id === local.id);
  if (!server.enabled || change.operation !== "upsert" || !change.payloadJson || change.lastErrorCode !== "VERSION_CONFLICT" ||
      (current?.version ?? null) !== change.baseVersion || local.reverse || current?.reverse) return;
  const currency = await new SqliteCurrencyRepository(db).getByCode(local.money.currencyCode);
  if (!currency?.enabled) return;
  const payload = JSON.parse(change.payloadJson);
  const sharing = disclosure(ledger, local, true);
  if (payload.share && JSON.stringify(payload.share) !== JSON.stringify(sharing.shares)) return;
  try {
    const { allocations } = previewPayment(ledger, local, currency);
    if (!allocations.some((part, index) => payload.allocations[index]?.available !== part.available)) return;
    const lines = allocations.map(part =>
      `${ledger.eligible.get(part.debtId)?.title || part.debtId} · ${part.available} → ${part.remaining}`);
    if (payload.share) lines.push(`Shared request · ${sharing.shared.amount}. Outside · ${sharing.outside.amount}.`);
    if (possibleDuplicate(server.payments, local, local.id)) lines.push("A similar payment already exists. Check for a duplicate.");
    return {
      summary: lines.join("\n"),
      payload: JSON.stringify({ ...payload, allocations: allocations.map(({ debtId, amount, available }) =>
        ({ debtId, amount, available })) }),
    };
  } catch {
    // The original split no longer fits. It can still be saved for manual re-entry.
    return undefined;
  }
}

export async function reviewPaymentConflict(db: SQLiteDatabase, remote: Remote, owner: string, id: string) {
  const server = await readServer(remote, owner);
  const { changes, versions } = affectedChanges(await new SqliteSyncStore(db).getFinancialQueue(owner), id);
  const revisions = await unsentRevisions(db, owner, versions);
  const titles = new Map((await new SqliteDebtRepository(db).getAllByOwner(owner)).map(d => [d.id, d.title]));
  const serverTitles = new Map(server.debts.map(d => [d.id, d.title]));
  const local: string[] = [];
  const online: string[] = [];
  let retry;
  for (const change of changes.filter(m => m.entityType === "debt")) {
    const data = JSON.parse(change.payloadJson ?? "{}");
    const debt = server.debts.find(d => d.id === change.entityId);
    local.push(data.removeDebt || change.operation === "delete"
      ? "Delete " + (debt?.title || change.entityId) : `${data.title} · ${data.amount} ${data.currency}`);
    online.push(debt ? `${debt.title} · ${debt.money.amount} ${debt.money.currencyCode}` : "No active debt");
  }
  for (const paymentId of versions.keys()) {
    const row = revisions.filter(r => r.payment_id === paymentId).at(-1);
    if (!row) throw new Error("Could not verify the saved payment.");
    const payment: Payment = JSON.parse(row.snapshot);
    const member = await new SqliteMemberRepository(db).getById(owner, payment.memberId);
    const current = server.payments.find(p => p.id === paymentId);
    local.push((row.deleted ? "Delete payment · " : "") + (member?.displayName || payment.memberId)
      + " · " + describe(payment, titles));
    online.push(current ? describe(current, serverTitles) : "No active copy of this payment");
    const balances = memberLedger(owner, payment.memberId, server.debts, server.payments, paymentId);
    for (const part of payment.allocations) {
      const capacity = balances.remaining.get(part.debtId);
      online.push((serverTitles.get(part.debtId) || titles.get(part.debtId) || part.debtId) +
        (capacity ? ` · ${capacity.amount} ${capacity.currencyCode} before this payment` : " · unavailable"));
    }
    if (changes.length === 1 && changes[0].entityType === "payment" && !row.deleted) {
      retry = await quote(db, changes[0], payment, server, balances);
    }
  }
  return {
    owner, id, summary: local.join("\n\n"), server: online.join("\n\n"), count: changes.length, retry,
    serverVersions: [...server.debts, ...server.payments].map(item => [item.id, item.version]),
    fingerprint: JSON.stringify([changes, revisions]),
  };
}

export type PaymentConflict = Awaited<ReturnType<typeof reviewPaymentConflict>>;

export async function resolvePaymentConflict(
  db: SQLiteDatabase, remote: Remote, review: PaymentConflict, action: "restore" | "retry",
) {
  const { owner, id } = review;
  const fresh = await reviewPaymentConflict(db, remote, owner, id);
  if (JSON.stringify(fresh) !== JSON.stringify(review)) throw new Error(changed);
  await db.withExclusiveTransactionAsync(async tx => {
    const store = new SqliteSyncStore(tx);
    const { changes, versions } = affectedChanges(await store.getFinancialQueue(owner), id);
    const revisions = await unsentRevisions(tx, owner, versions);
    if (JSON.stringify([changes, revisions]) !== fresh.fingerprint) {
      throw new Error(changed);
    }
    if (action === "retry") {
      if (!fresh.retry) throw new Error(changed);
      await tx.runAsync(
        `UPDATE sync_outbox SET id = ?, payload_json = ?, status = 'pending', attempt_count = 0,
          last_error_code = NULL, last_error = NULL WHERE owner_user_id = ? AND id = ?`,
        [Crypto.randomUUID(), fresh.retry.payload, owner, id],
      );
      return;
    }
    // Move unsent history out of the server version namespace. Bootstrap can
    // now import a different revision with the same version without losing either.
    await tx.runAsync(
      `INSERT INTO payment_recovery (owner_user_id, mutation_id, summary, changes_json, revisions_json)
       VALUES (?, ?, ?, ?, ?)`, [owner, id, fresh.summary, JSON.stringify(changes), JSON.stringify(revisions)],
    );
    for (const [payment, version] of versions) {
      await tx.runAsync("DELETE FROM payment_revisions WHERE owner_user_id = ? AND payment_id = ? AND version >= ?",
        [owner, payment, version]);
    }
    for (const change of changes) {
      await tx.runAsync("DELETE FROM sync_outbox WHERE owner_user_id = ? AND id = ?", [owner, change.id]);
    }
    await store.requireBootstrap(owner);
  });
}
