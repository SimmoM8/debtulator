import type { SQLiteDatabase } from "expo-sqlite";

import type { SyncMutation } from "./syncTypes";

type Correction = { id: string; version: number };
type Revision = { payment_id: string; version: number; snapshot: string; deleted: number };

function corrections(change: SyncMutation): Correction[] {
  if (change.entityType !== "debt" || !change.payloadJson) return [];
  return JSON.parse(change.payloadJson).paymentCorrections ?? [];
}

export function isPaymentChange(change: SyncMutation) {
  try {
    return change.entityType === "payment" || corrections(change).length > 0;
  } catch {
    return false;
  }
}

// A corrected debt and all the payments it changed must move together. Follow
// subsequent edits transitively without dropping independent queued work.
export function affectedChanges(queue: SyncMutation[], id: string) {
  const first = queue.find(change => change.id === id);
  if (!first || first.status === "pending" || !isPaymentChange(first)) {
    throw new Error("This change is no longer blocked. Refresh sync status.");
  }
  const keys = new Set([first.entityType + "/" + first.entityId]);
  const entries = queue.map(change => ({
    change, keys: [change.entityType + "/" + change.entityId,
      ...corrections(change).map(item => "payment/" + item.id)],
  }));
  let count;
  do {
    count = keys.size;
    for (const entry of entries) {
      if (entry.keys.some(key => keys.has(key))) entry.keys.forEach(key => keys.add(key));
    }
  } while (keys.size > count);
  const changes = entries.filter(entry => keys.has(entry.keys[0])).map(entry => entry.change);
  if (changes.some(change => change.status === "pending" && change.attemptCount > 0)) {
    throw new Error("A related change still needs a sync receipt. Retry sync first.");
  }
  const versions = new Map<string, number>();
  for (const change of changes) {
    const parts = change.entityType === "payment"
      ? [{ id: change.entityId, version: change.baseVersion ?? -1 }] : corrections(change);
    for (const part of parts) {
      versions.set(part.id, Math.min(versions.get(part.id) ?? Infinity, part.version + 1));
    }
  }
  return { changes, versions };
}

export async function unsentRevisions(db: SQLiteDatabase, owner: string, versions: Map<string, number>) {
  const revisions: Revision[] = [];
  for (const [id, version] of versions) {
    revisions.push(...await db.getAllAsync<Revision>(
      `SELECT * FROM payment_revisions WHERE owner_user_id = ? AND payment_id = ?
       AND version >= ? ORDER BY version`, [owner, id, version],
    ));
  }
  return revisions;
}

export function recoveryNotes(db: SQLiteDatabase, owner: string) {
  return db.getAllAsync<{ id: string; summary: string; restored: number }>(
    `SELECT mutation_id AS id, summary, restored FROM payment_recovery
     WHERE owner_user_id = ? AND dismissed = 0 ORDER BY rowid`, [owner],
  );
}

export async function dismissRecovery(db: SQLiteDatabase, owner: string, id: string) {
  await db.runAsync(
    "UPDATE payment_recovery SET dismissed = 1 WHERE owner_user_id = ? AND mutation_id = ? AND restored = 1",
    [owner, id],
  );
}
