import * as Crypto from "expo-crypto";
import type { SQLiteDatabase } from "expo-sqlite";

import type {
  LocalSyncMutationStatus,
  SyncEntityType,
  SyncMutation,
  SyncOperation,
} from "./syncTypes";

type SyncMutationRow = {
  id: string;
  owner_user_id: string;
  entity_type: SyncEntityType;
  entity_id: string;
  operation: SyncOperation;
  base_version: number | null;
  payload_json: string | null;
  created_at: string;
  attempt_count: number;
  status: LocalSyncMutationStatus;
  last_error_code: string | null;
  last_error: string | null;
};

type SyncStateRow = {
  last_remote_sequence: string;
  bootstrap_completed: number;
};

type SyncPayloadRepairRow = {
  id: string;
  entity_type: SyncEntityType;
  entity_id: string;
  base_version: number | null;
  status: LocalSyncMutationStatus;
  payload_json: string;
  attempt_count: number;
  last_error_code: string | null;
  last_error: string | null;
};

export class SqliteSyncStore {
  constructor(private readonly db: SQLiteDatabase) {}

  async enqueue(input: {
    id: string;
    ownerUserId: string;
    entityType: SyncEntityType;
    entityId: string;
    operation: SyncOperation;
    baseVersion: number | null;
    payload: unknown | null;
    createdAt: string;
  }): Promise<void> {
    // While awaiting bootstrap only the set-aside records are stale. Other
    // members and unrelated debts must remain editable offline.
    if (input.entityType !== "member" && await this.db.getFirstAsync(
      `SELECT 1 FROM payment_recovery r WHERE r.owner_user_id = ? AND r.restored = 0 AND (
         EXISTS (SELECT 1 FROM json_each(r.changes_json) c
                 WHERE c.value ->> 'entityType' = ? AND c.value ->> 'entityId' = ?)
         OR EXISTS (SELECT 1 FROM json_each(r.revisions_json) v
                    WHERE v.value ->> 'payment_id' IN (
                      SELECT ? UNION ALL SELECT value ->> 'id' FROM json_each(?, '$.paymentCorrections')
                    ))
       ) LIMIT 1`,
      [input.ownerUserId, input.entityType, input.entityId, input.entityId, JSON.stringify(input.payload ?? null)],
    )) throw new Error("Finish restoring this record before editing it again.");

    await this.db.runAsync(
      `
        INSERT INTO sync_outbox (
          id,
          owner_user_id,
          entity_type,
          entity_id,
          operation,
          base_version,
          payload_json,
          created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        input.id,
        input.ownerUserId,
        input.entityType,
        input.entityId,
        input.operation,
        input.baseVersion,
        input.payload === null ? null : JSON.stringify(input.payload),
        input.createdAt,
      ],
    );
  }

  async getPending(
    ownerUserId: string,
    limit = 100,
  ): Promise<SyncMutation[]> {
    const rows = await this.db.getAllAsync<SyncMutationRow>(
      `
        SELECT
          id,
          owner_user_id,
          entity_type,
          entity_id,
          operation,
          base_version,
          payload_json,
          created_at,
          attempt_count,
          status,
          last_error_code,
          last_error
        FROM sync_outbox
        WHERE owner_user_id = ?
          AND status = 'pending'
          AND (entity_type = 'member' OR NOT EXISTS (
            SELECT 1 FROM sync_outbox AS blocked
            WHERE blocked.owner_user_id = sync_outbox.owner_user_id
              AND (sync_outbox.entity_type = 'payment' OR blocked.entity_type = 'payment' OR
                (blocked.entity_type = 'debt' AND blocked.entity_id = sync_outbox.entity_id))
              AND blocked.status IN ('conflict', 'rejected')
          ))
        ORDER BY
          CASE
            WHEN operation = 'upsert' AND entity_type = 'member' THEN 1
            -- A payment may be released before a later offline debt edit.
            -- Keep those operations in transaction order, even after clock changes.
            WHEN entity_type IN ('debt', 'payment') THEN 2
            ELSE 3
          END,
          CASE WHEN entity_type = 'member' THEN created_at END ASC,
          rowid ASC
        LIMIT ?
      `,
      [ownerUserId, limit],
    );

    return rows.map(mapMutationRow);
  }

  async repairNonWritableTimestampPayloads(
    ownerUserId: string,
  ): Promise<void> {
    const rows = await this.db.getAllAsync<SyncPayloadRepairRow>(
      `
        SELECT
          id,
          entity_type,
          entity_id,
          base_version,
          status,
          payload_json,
          attempt_count,
          last_error_code,
          last_error
        FROM sync_outbox
        WHERE owner_user_id = ?
          AND operation = 'upsert'
          AND entity_type IN ('member', 'debt')
          AND payload_json IS NOT NULL
          AND status IN ('pending', 'conflict', 'rejected')
      `,
      [ownerUserId],
    );

    for (const row of rows) {
      let payload: unknown;

      try {
        payload = JSON.parse(row.payload_json);
      } catch {
        continue;
      }

      if (
        typeof payload !== "object" ||
        payload === null ||
        Array.isArray(payload)
      ) {
        continue;
      }

      const writablePayload = {
        ...(payload as Record<string, unknown>),
      };
      let payloadChanged = false;
      let recoverRejected = false;

      if (row.entity_type === "member" && row.base_version !== null) {
        if (Object.prototype.hasOwnProperty.call(writablePayload, "createdAt")) {
          delete writablePayload.createdAt;
          payloadChanged = true;
        }

        recoverRejected =
          row.status === "rejected" &&
          row.last_error_code === "INVALID_PAYLOAD" &&
          row.last_error?.includes("createdAt") === true &&
          row.last_error?.includes("not writable") === true;
      } else if (row.base_version === null) {
        const hasValidCreatedAt =
          typeof writablePayload.createdAt === "string" &&
          writablePayload.createdAt.length > 0;

        if (!hasValidCreatedAt) {
          const table = row.entity_type === "member" ? "members" : "debts";
          const entity = await this.db.getFirstAsync<{ created_at: string }>(
            `
              SELECT created_at
              FROM ${table}
              WHERE owner_user_id = ?
                AND id = ?
              LIMIT 1
            `,
            [ownerUserId, row.entity_id],
          );

          if (entity?.created_at) {
            writablePayload.createdAt = entity.created_at;
            payloadChanged = true;
          }
        }

        recoverRejected =
          row.status === "rejected" &&
          row.last_error_code === "INVALID_PAYLOAD" &&
          row.last_error?.includes("createdAt") === true &&
          row.last_error?.includes("must be a string") === true &&
          typeof writablePayload.createdAt === "string" &&
          writablePayload.createdAt.length > 0;
      }

      const recoverIdempotencyReuse =
        row.status === "rejected" &&
        row.last_error_code === "IDEMPOTENCY_KEY_REUSED";

      if (!payloadChanged && !recoverRejected && !recoverIdempotencyReuse) {
        continue;
      }

      const recover = recoverRejected || recoverIdempotencyReuse;
      const rotateMutationId =
        recover ||
        row.status !== "pending" ||
        row.attempt_count > 0;
      // A repaired member create can be a rename queued before the first
      // create synced. Let prepareMutation check its version again.
      const retryMemberCreate =
        row.entity_type === "member" && row.base_version === null &&
        (recover || row.status === "pending");

      await this.db.runAsync(
        `
          UPDATE sync_outbox
          SET
            id = ?,
            payload_json = ?,
            attempt_count = ?,
            status = ?,
            last_error_code = ?,
            last_error = ?
          WHERE owner_user_id = ? AND id = ?
        `,
        [
          rotateMutationId ? Crypto.randomUUID() : row.id,
          JSON.stringify(writablePayload),
          retryMemberCreate ? 0 : row.attempt_count,
          recover ? "pending" : row.status,
          recover ? null : row.last_error_code,
          recover ? null : row.last_error,
          ownerUserId,
          row.id,
        ],
      );
    }
  }

  async getFinancialQueue(owner: string) {
    const rows = await this.db.getAllAsync<SyncMutationRow>(
      "SELECT * FROM sync_outbox WHERE owner_user_id = ? AND entity_type IN ('debt','payment') ORDER BY rowid",
      [owner],
    );
    return rows.map(mapMutationRow);
  }

  async getBlockingFailures(
    ownerUserId: string,
  ): Promise<SyncMutation[]> {
    const rows = await this.db.getAllAsync<SyncMutationRow>(
      `
        SELECT
          id,
          owner_user_id,
          entity_type,
          entity_id,
          operation,
          base_version,
          payload_json,
          created_at,
          attempt_count,
          status,
          last_error_code,
          last_error
        FROM sync_outbox
        WHERE owner_user_id = ?
          AND status IN ('conflict', 'rejected')
        ORDER BY created_at ASC, id ASC
      `,
      [ownerUserId],
    );

    return rows.map(mapMutationRow);
  }

  async requeueRecoverableMemberConflicts(
    ownerUserId: string,
  ): Promise<void> {
    await this.db.runAsync(
      `
        UPDATE sync_outbox
        SET
          status = 'pending',
          last_error_code = NULL,
          last_error = NULL
        WHERE owner_user_id = ?
          AND status = 'conflict'
          AND entity_type = 'member'
          AND operation = 'upsert'
          AND base_version IS NOT NULL
          AND attempt_count < 3
      `,
      [ownerUserId],
    );
  }

  /**
   * Retry only an explicitly reviewed stale debt update. Never rebase a debt
   * automatically: the user must first compare local and server financial data.
   * A fresh mutation ID avoids replaying the old, recorded conflict result.
   * The server will still reject a second concurrent version change.
   */
  async requeueReviewedDebtConflict(
    ownerUserId: string,
    mutationId: string,
    serverVersion: number,
  ): Promise<boolean> {
    if (!Number.isSafeInteger(serverVersion) || serverVersion < 0) {
      return false;
    }

    const result = await this.db.runAsync(
      `
        UPDATE sync_outbox
        SET id = ?, base_version = ?, attempt_count = 0,
            status = 'pending', last_error_code = NULL, last_error = NULL
        WHERE owner_user_id = ? AND id = ?
          AND entity_type = 'debt' AND operation = 'upsert'
          AND base_version IS NOT NULL
          AND status = 'conflict' AND last_error_code = 'VERSION_CONFLICT'
          AND NOT EXISTS (
            SELECT 1 FROM sync_outbox AS other
            WHERE other.owner_user_id = sync_outbox.owner_user_id
              AND other.entity_type = sync_outbox.entity_type
              AND other.entity_id = sync_outbox.entity_id
              AND other.id <> sync_outbox.id
              AND (other.status <> 'pending' OR other.attempt_count > 0
                   OR other.rowid < sync_outbox.rowid)
          )
      `,
      [Crypto.randomUUID(), serverVersion, ownerUserId, mutationId],
    );
    return result.changes === 1;
  }

  /** Run in the same transaction as restoring the reviewed server snapshot. */
  async withdrawStaleDeletion(ownerUserId: string, debtId: string, mutationId: string) {
    const result = await this.db.runAsync(
      `DELETE FROM sync_outbox
       WHERE owner_user_id = ? AND entity_id = ? AND id = ?
         AND entity_type = 'debt' AND operation = 'delete'
         AND status = 'conflict' AND last_error_code = 'VERSION_CONFLICT'
         AND base_version IS NOT NULL AND payload_json IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM sync_outbox AS other
           WHERE other.owner_user_id = sync_outbox.owner_user_id
             AND other.entity_type = 'debt' AND other.entity_id = sync_outbox.entity_id
             AND other.id <> sync_outbox.id
         )`,
      [ownerUserId, debtId, mutationId],
    );
    return result.changes === 1;
  }

  async hasBlockingFailure(ownerUserId: string): Promise<boolean> {
    const row = await this.db.getFirstAsync<{ count: number }>(
      `
        SELECT COUNT(*) AS count
        FROM sync_outbox
        WHERE owner_user_id = ?
          AND status IN ('conflict', 'rejected')
      `,
      [ownerUserId],
    );

    return (row?.count ?? 0) > 0;
  }

  async getEntityVersion(
    ownerUserId: string,
    entityType: SyncEntityType,
    entityId: string,
  ): Promise<number | null> {
    const table = entityType === "payment" ? "payments" : entityType === "member" ? "members" : "debts";

    const row = await this.db.getFirstAsync<{ version: number | null }>(
      `
        SELECT version
        FROM ${table}
        WHERE owner_user_id = ?
          AND id = ?
        LIMIT 1
      `,
      [ownerUserId, entityId],
    );

    return row?.version ?? null;
  }

  async updateBaseVersion(
    id: string,
    baseVersion: number,
    payloadJson: string | null,
  ): Promise<void> {
    await this.db.runAsync(
      `
        UPDATE sync_outbox
        SET base_version = ?, payload_json = ?
        WHERE id = ?
          AND attempt_count = 0
          AND status = 'pending'
      `,
      [baseVersion, payloadJson, id],
    );
  }

  async markApplied(
    mutation: SyncMutation,
    version: number | null,
  ): Promise<void> {
    // A later offline payment edit may already be visible. Never rewind it.
    if (mutation.entityType === "payment") {
      if (version !== (mutation.baseVersion ?? -1) + 1) {
        throw new Error("Unexpected payment acknowledgement version.");
      }
    } else if (version !== null) {
      const table = mutation.entityType === "member" ? "members" : "debts";

      await this.db.runAsync(
        `
          UPDATE ${table}
          SET version = ?
          WHERE owner_user_id = ?
            AND id = ?
        `,
        [version, mutation.ownerUserId, mutation.entityId],
      );

      if (
        mutation.entityType === "member" &&
        mutation.operation === "upsert" &&
        mutation.baseVersion === null
      ) {
        await this.requeueDependentDebtCreates(
          mutation.ownerUserId,
          mutation.entityId,
        );
      }
    }

    await this.db.runAsync(
      `
        DELETE FROM sync_outbox
        WHERE id = ?
      `,
      [mutation.id],
    );
  }

  // A member create can fail before its debts reach the server. Once it
  // succeeds, retry only those unsynced creates with fresh idempotency keys.
  private async requeueDependentDebtCreates(
    ownerUserId: string,
    memberId: string,
  ): Promise<void> {
    const rows = await this.db.getAllAsync<{ id: string }>(
      `
        SELECT o.id
        FROM sync_outbox o
        JOIN debts d ON d.owner_user_id = o.owner_user_id AND d.id = o.entity_id
        WHERE o.owner_user_id = ? AND d.member_id = ? AND d.version IS NULL
          AND o.entity_type = 'debt' AND o.operation = 'upsert'
          AND o.base_version IS NULL AND o.status = 'rejected'
          AND o.last_error_code = 'MEMBER_NOT_FOUND'
          AND json_valid(o.payload_json)
          AND json_extract(o.payload_json, '$.memberId') = d.member_id
      `,
      [ownerUserId, memberId],
    );

    for (const row of rows) {
      await this.db.runAsync(
        `
          UPDATE sync_outbox
          SET id = ?, status = 'pending', last_error_code = NULL, last_error = NULL
          WHERE owner_user_id = ? AND id = ?
        `,
        [Crypto.randomUUID(), ownerUserId, row.id],
      );
    }
  }

  async rebaseMemberConflict(
    id: string,
    remoteVersion: number,
    errorCode: string | null,
    error: string,
  ): Promise<void> {
    await this.db.runAsync(
      `
        UPDATE sync_outbox
        SET
          id = ?,
          base_version = ?,
          status = 'pending',
          attempt_count = attempt_count + 1,
          last_error_code = ?,
          last_error = ?
        WHERE id = ?
          AND status = 'pending'
          AND entity_type = 'member'
          AND operation = 'upsert'
      `,
      [Crypto.randomUUID(), remoteVersion, errorCode, error, id],
    );
  }

  async markConflict(
    id: string,
    errorCode: string | null,
    error: string,
  ): Promise<void> {
    await this.markBlocked(id, "conflict", errorCode, error);
  }

  async markRejected(
    id: string,
    errorCode: string | null,
    error: string,
  ): Promise<void> {
    await this.markBlocked(id, "rejected", errorCode, error);
  }

  async markRetry(id: string, error: string): Promise<void> {
    await this.db.runAsync(
      `
        UPDATE sync_outbox
        SET
          attempt_count = attempt_count + 1,
          last_error_code = 'TEMPORARY_FAILURE',
          last_error = ?
        WHERE id = ?
      `,
      [error, id],
    );
  }

  async getLastRemoteSequence(ownerUserId: string): Promise<string> {
    const row = await this.getState(ownerUserId);
    return row?.last_remote_sequence ?? "0";
  }

  async setLastRemoteSequence(
    ownerUserId: string,
    sequence: string,
  ): Promise<void> {
    assertCursor(sequence);

    await this.db.runAsync(
      `
        INSERT INTO sync_state (
          owner_user_id,
          last_remote_sequence,
          bootstrap_completed
        )
        VALUES (?, ?, 1)

        ON CONFLICT(owner_user_id) DO UPDATE SET
          last_remote_sequence = excluded.last_remote_sequence
      `,
      [ownerUserId, sequence],
    );
  }

  async isBootstrapCompleted(ownerUserId: string): Promise<boolean> {
    const row = await this.getState(ownerUserId);
    return row?.bootstrap_completed === 1;
  }

  async completeBootstrap(
    ownerUserId: string,
    cursor: string,
  ): Promise<void> {
    assertCursor(cursor);

    await this.db.runAsync(
      `
        INSERT INTO sync_state (
          owner_user_id,
          last_remote_sequence,
          bootstrap_completed
        )
        VALUES (?, ?, 1)

        ON CONFLICT(owner_user_id) DO UPDATE SET
          last_remote_sequence = excluded.last_remote_sequence,
          bootstrap_completed = 1
      `,
      [ownerUserId, cursor],
    );
  }

  async requireBootstrap(ownerUserId: string): Promise<void> {
    await this.db.runAsync(
      `
        INSERT INTO sync_state (
          owner_user_id,
          last_remote_sequence,
          bootstrap_completed
        )
        VALUES (?, '0', 0)

        ON CONFLICT(owner_user_id) DO UPDATE SET
          bootstrap_completed = 0
      `,
      [ownerUserId],
    );
  }

  private async getState(ownerUserId: string): Promise<SyncStateRow | null> {
    return (
      (await this.db.getFirstAsync<SyncStateRow>(
        `
          SELECT
            last_remote_sequence,
            bootstrap_completed
          FROM sync_state
          WHERE owner_user_id = ?
        `,
        [ownerUserId],
      )) ?? null
    );
  }

  private async markBlocked(
    id: string,
    status: "conflict" | "rejected",
    errorCode: string | null,
    error: string,
  ): Promise<void> {
    await this.db.runAsync(
      `
        UPDATE sync_outbox
        SET
          status = ?,
          attempt_count = attempt_count + 1,
          last_error_code = ?,
          last_error = ?
        WHERE id = ?
      `,
      [status, errorCode, error, id],
    );
  }
}

function mapMutationRow(row: SyncMutationRow): SyncMutation {
  return {
    id: row.id,
    ownerUserId: row.owner_user_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    operation: row.operation,
    baseVersion: row.base_version,
    payloadJson: row.payload_json,
    createdAt: row.created_at,
    attemptCount: row.attempt_count,
    status: row.status,
    lastErrorCode: row.last_error_code,
    lastError: row.last_error,
  };
}

function assertCursor(value: string): void {
  if (!/^\d+$/.test(value)) {
    throw new Error("Sync cursor must contain only decimal digits.");
  }
}
