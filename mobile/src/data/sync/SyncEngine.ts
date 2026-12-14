import type { SQLiteDatabase } from "expo-sqlite";

import { emitDataChanged, type DataResource } from "@/src/data/sqlite/dataChanges";
import { SqliteCurrencyRepository } from "@/src/features/currencies/data/SqliteCurrencyRepository";
import { SqliteDebtRepository } from "@/src/features/debts/data/SqliteDebtRepository";
import { syncPayloadToDebt } from "@/src/features/debts/utils/debtMapper";
import { SqliteLinkedAccountSummaryRepository } from "@/src/features/members/data/SqliteLinkedAccountSummaryRepository";
import { SqliteMemberRepository } from "@/src/features/members/data/SqliteMemberRepository";
import { syncPayloadToMember } from "@/src/features/members/utils/memberMapper";
import { SqlitePaymentRepository } from "@/src/features/payments/data/SqlitePaymentRepository";
import { syncPayloadToPayment } from "@/src/features/payments/data/paymentMapper";
import { SqliteProfileRepository } from "@/src/features/profile/data/SqliteProfileRepository";

import {
  BackendSyncGateway,
  SyncCursorExpiredError,
} from "./BackendSyncGateway";
import { getCompleteBootstrap } from "./bootstrapItems";
import { SqliteSyncStore } from "./SqliteSyncStore";
import type {
  RemoteSyncChange,
  SyncBootstrapItem,
  SyncEntityType,
  SyncMutation,
  SyncMutationResult,
} from "./syncTypes";

export class SyncBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SyncBlockedError";
  }
}

export class SyncEngine {
  private runningPromise: Promise<void> | null = null;
  private rerunRequested = false;

  constructor(
    private readonly db: SQLiteDatabase,
    private readonly remote: BackendSyncGateway,
  ) {}

  sync(ownerUserId: string): Promise<void> {
    if (this.runningPromise) {
      this.rerunRequested = true;
      return this.runningPromise;
    }

    this.runningPromise = this.runUntilSettled(ownerUserId).finally(() => {
      this.runningPromise = null;
    });

    return this.runningPromise;
  }

  private async runUntilSettled(ownerUserId: string): Promise<void> {
    do {
      this.rerunRequested = false;
      await this.performSync(ownerUserId);
    } while (this.rerunRequested);
  }

  private async performSync(ownerUserId: string): Promise<void> {
    const syncStore = new SqliteSyncStore(this.db);

    /*
     * Member display-name upserts contain only private member fields.
     * If the backend changed the same member meanwhile (for example when a
     * member link was accepted), retry the stale local rename instead of
     * permanently blocking every future pull.
     */
    await syncStore.repairNonWritableTimestampPayloads(ownerUserId);
    await syncStore.requeueRecoverableMemberConflicts(ownerUserId);
    await this.push(ownerUserId);

    if (await syncStore.hasBlockingFailure(ownerUserId)) {
      const failures = await syncStore.getBlockingFailures(ownerUserId);
      throw new SyncBlockedError(describeBlockingFailure(failures[0]));
    }

    /*
     * Reference/account data is synchronized before debt bootstrap/pull so
     * every incoming debt currency is already known locally and the user's
     * base currency is available to local summary calculations.
     */
    await this.syncReferenceData(ownerUserId);

    if (!(await syncStore.isBootstrapCompleted(ownerUserId))) {
      await this.bootstrap(ownerUserId);
      if (this.rerunRequested) return;
    }

    try {
      await this.pull(ownerUserId);
    } catch (error) {
      if (!(error instanceof SyncCursorExpiredError)) {
        throw error;
      }

      await syncStore.requireBootstrap(ownerUserId);
      await this.bootstrap(ownerUserId);
      if (this.rerunRequested) return;
      await this.pull(ownerUserId);
    }
  }

  private async syncReferenceData(ownerUserId: string): Promise<void> {
    const [currencies, profile, linkedAccounts] = await Promise.all([
      this.remote.getCurrencyCatalogue(),
      this.remote.getProfile(),
      this.remote.getLinkedAccountSummaries(),
    ]);

    if (currencies.length === 0) {
      throw new Error("Backend returned an empty currency catalogue.");
    }

    if (profile.userId !== ownerUserId) {
      throw new Error("Backend returned a profile for another user.");
    }

    const returnedCodes = new Set(currencies.map((currency) => currency.code));

    await this.db.withExclusiveTransactionAsync(async (tx) => {
      const currencyRepository = new SqliteCurrencyRepository(tx);
      const profileRepository = new SqliteProfileRepository(tx);
      const linkedAccountRepository =
        new SqliteLinkedAccountSummaryRepository(tx);

      await currencyRepository.replaceCatalogue(currencies);

      const baseCurrency =
        returnedCodes.has(profile.baseCurrencyCode)
          ? profile.baseCurrencyCode
          : (await currencyRepository.getByCode(profile.baseCurrencyCode))?.code;

      if (!baseCurrency) {
        throw new Error(
          `Backend profile references unknown base currency '${profile.baseCurrencyCode}'.`,
        );
      }

      await profileRepository.save({
        ...profile,
        baseCurrencyCode: baseCurrency,
      });
      await linkedAccountRepository.replaceForOwner(
        ownerUserId,
        linkedAccounts,
      );
    });

    emitDataChanged("currencies", "profile", "linkedAccounts");
  }

  private async push(ownerUserId: string): Promise<void> {
    const syncStore = new SqliteSyncStore(this.db);

    while (true) {
      const mutations = await syncStore.getPending(ownerUserId);

      if (mutations.length === 0) {
        return;
      }

      for (const storedMutation of mutations) {
        const mutation = await this.prepareMutation(syncStore, storedMutation);

        let result: SyncMutationResult;

        try {
          result = await this.remote.pushMutation(mutation);
        } catch (error) {
          const message = getErrorMessage(error);
          await syncStore.markRetry(mutation.id, message);
          throw error;
        }

        const blocked = await this.applyMutationResult(mutation, result);

        if (blocked) {
          throw new SyncBlockedError(
            result.message ??
              `Synchronization ${result.status} for ${result.entityType} ${result.entityId}.`,
          );
        }

        if (result.status === "retry") {
          throw new Error(
            result.message ?? "The backend asked the mutation to be retried.",
          );
        }
      }
    }
  }

  private async prepareMutation(
    syncStore: SqliteSyncStore,
    mutation: SyncMutation,
  ): Promise<SyncMutation> {
    if (mutation.entityType === "payment" || mutation.attemptCount > 0) {
      return mutation;
    }

    const localVersion = await syncStore.getEntityVersion(
      mutation.ownerUserId,
      mutation.entityType,
      mutation.entityId,
    );

    if (localVersion === null || localVersion === mutation.baseVersion) {
      return mutation;
    }

    // A manually reviewed conflict can have a newer base than the local row.
    // Only advance versions after earlier local writes have been acknowledged.
    if (mutation.entityType === "debt" && mutation.baseVersion !== null &&
        mutation.baseVersion > localVersion) {
      return mutation;
    }

    // An offline edit may have been queued before its record was created
    // remotely. Once a version exists, createdAt is no longer writable.
    let payloadJson = mutation.payloadJson;
    if (
      mutation.operation === "upsert" &&
      mutation.baseVersion === null &&
      payloadJson !== null
    ) {
      const payload = JSON.parse(payloadJson);
      delete payload.createdAt;
      payloadJson = JSON.stringify(payload);
    }

    await syncStore.updateBaseVersion(mutation.id, localVersion, payloadJson);

    return {
      ...mutation,
      baseVersion: localVersion,
      payloadJson,
    };
  }

  private async applyMutationResult(
    mutation: SyncMutation,
    result: SyncMutationResult,
  ): Promise<boolean> {
    if (
      result.entityType !== mutation.entityType ||
      result.entityId !== mutation.entityId
    ) {
      throw new Error("Backend sync result does not match the local mutation.");
    }

    let blocked = false;

    await this.db.withExclusiveTransactionAsync(async (tx) => {
      const syncStore = new SqliteSyncStore(tx);

      switch (result.status) {
        case "applied":
          await syncStore.markApplied(mutation, result.version);
          return;
        case "conflict":
          if (canRebaseMemberConflict(mutation, result)) {
            await syncStore.rebaseMemberConflict(
              mutation.id,
              result.version,
              result.errorCode,
              result.message ?? "The remote member changed.",
            );
            return;
          }

          await syncStore.markConflict(
            mutation.id,
            result.errorCode,
            result.message ?? "The remote record changed.",
          );
          blocked = true;
          return;
        case "rejected":
          await syncStore.markRejected(
            mutation.id,
            result.errorCode,
            result.message ?? "The backend rejected the local change.",
          );
          blocked = true;
          return;
        case "retry":
          await syncStore.markRetry(
            mutation.id,
            result.message ?? "Temporary synchronization failure.",
          );
          return;
      }
    });

    return blocked;
  }

  private async bootstrap(ownerUserId: string): Promise<void> {
    const start = await this.remote.startBootstrap();

    const memberItems = start.entityTypes.includes("member")
      ? await getCompleteBootstrap(this.remote, "member")
      : [];

    const debtItems = start.entityTypes.includes("debt")
      ? await getCompleteBootstrap(this.remote, "debt")
      : [];
    const paymentItems = start.entityTypes.includes("payment")
      ? await getCompleteBootstrap(this.remote, "payment")
      : null;

    const changedResources = new Set<DataResource>();

    await this.db.withExclusiveTransactionAsync(async (tx) => {
      const payments = new SqlitePaymentRepository(tx);
      const memberRepository = new SqliteMemberRepository(tx);
      const debtRepository = new SqliteDebtRepository(tx);
      const syncStore = new SqliteSyncStore(tx);

      if (await this.deferIncomingChanges(syncStore, ownerUserId)) return;

      if (!paymentItems && await tx.getFirstAsync(
        "SELECT 1 FROM payments WHERE owner_user_id = ? LIMIT 1", [ownerUserId],
      )) throw new Error("This server cannot restore your payments.");
      await tx.runAsync("DELETE FROM payment_allocations WHERE owner_user_id = ?", [ownerUserId]);
      await tx.runAsync("DELETE FROM payments WHERE owner_user_id = ?", [ownerUserId]);
      await tx.runAsync("DELETE FROM debts WHERE owner_user_id = ?", [ownerUserId]);
      await tx.runAsync("DELETE FROM members WHERE owner_user_id = ?", [ownerUserId]);

      for (const item of memberItems) {
        const member = syncPayloadToMember(item.payload);

        assertBootstrapIdentity(
          "member",
          ownerUserId,
          item,
          member.id,
          member.ownerUserId,
          member.version,
        );

        await memberRepository.save(member);
      }

      for (const item of debtItems) {
        const debt = syncPayloadToDebt(item.payload);

        assertBootstrapIdentity(
          "debt",
          ownerUserId,
          item,
          debt.id,
          debt.ownerUserId,
          debt.version,
        );

        await debtRepository.save(debt);
      }

      for (const item of paymentItems ?? []) {
        const payment = syncPayloadToPayment(item.payload);
        assertBootstrapIdentity("payment", ownerUserId, item, payment.id, payment.ownerUserId, payment.version);
        await payments.save(payment);
      }
      await payments.validateBalances(ownerUserId);
      changedResources.add("payments");
      await syncStore.completeBootstrap(ownerUserId, start.cursor);
      await tx.runAsync("UPDATE payment_recovery SET restored = 1 WHERE owner_user_id = ? AND restored = 0", [ownerUserId]);

      changedResources.add("members");
      changedResources.add("debts");
    });

    emitChanges(changedResources);
  }

  private async pull(ownerUserId: string): Promise<void> {
    const syncStore = new SqliteSyncStore(this.db);

    while (true) {
      const cursor = await syncStore.getLastRemoteSequence(ownerUserId);
      const response = await this.remote.getChangesAfter(cursor);

      if (response.changes.length === 0 && response.hasMore) {
        throw new Error("Backend returned an empty non-final sync page.");
      }

      if (response.changes.length > 0) {
        await this.applyChangeBatch(
          ownerUserId,
          response.changes,
          response.nextCursor,
        );
      } else if (response.nextCursor !== cursor) {
        await this.db.withExclusiveTransactionAsync(async (tx) => {
          await new SqliteSyncStore(tx).setLastRemoteSequence(
            ownerUserId,
            response.nextCursor,
          );
        });
      }

      // Keep the last confirmed capability for offline use, scoped to this owner.
      if (!response.hasMore && response.paymentsEnabled !== undefined) {
        const enabled = response.paymentsEnabled ? 1 : 0;
        const updated = await this.db.runAsync(
          "UPDATE sync_state SET payments_enabled = ? WHERE owner_user_id = ? AND payments_enabled <> ?",
          [enabled, ownerUserId, enabled],
        );
        if (updated.changes) emitDataChanged("debts");
      }

      if (this.rerunRequested || !response.hasMore) {
        return;
      }
    }
  }

  // A local save can land while a pull or bootstrap is in flight. Push it
  // before replacing SQLite rows or advancing the cursor, even after restart.
  private async deferIncomingChanges(store: SqliteSyncStore, ownerUserId: string) {
    if (!(await store.getPending(ownerUserId, 1)).length) return false;
    this.rerunRequested = true;
    return true;
  }

  private async applyChangeBatch(
    ownerUserId: string,
    changes: RemoteSyncChange[],
    nextCursor: string,
  ): Promise<void> {
    const changedResources = new Set<DataResource>();

    await this.db.withExclusiveTransactionAsync(async (tx) => {
      const payments = new SqlitePaymentRepository(tx);
      const memberRepository = new SqliteMemberRepository(tx);
      const debtRepository = new SqliteDebtRepository(tx);
      const syncStore = new SqliteSyncStore(tx);

      if (await this.deferIncomingChanges(syncStore, ownerUserId)) return;

      for (const change of changes) {
        switch (change.entityType) {
          case "member":
            if (change.operation === "delete") {
              await memberRepository.delete(ownerUserId, change.entityId);
            } else {
              if (!change.payload) {
                throw new Error("Missing member sync payload.");
              }

              const member = syncPayloadToMember(change.payload);
              assertRemoteIdentity(
                ownerUserId,
                change.entityId,
                member.id,
                member.ownerUserId,
              );
              await memberRepository.save(member);
            }

            changedResources.add("members");
            break;

          case "payment":
            if (change.operation === "delete") {
              await payments.delete(ownerUserId, change.entityId, change.changedAt);
            } else {
              if (!change.payload) throw new Error("Missing payment sync payload.");
              const payment = syncPayloadToPayment(change.payload);
              assertRemoteIdentity(ownerUserId, change.entityId, payment.id, payment.ownerUserId);
              await payments.applyIncoming(payment);
            }
            changedResources.add("payments");
            changedResources.add("debts");
            changedResources.add("members");
            break;

          case "debt":
            if (change.operation === "delete") {
              await debtRepository.delete(ownerUserId, change.entityId);
            } else {
              if (!change.payload) {
                throw new Error("Missing debt sync payload.");
              }

              const debt = syncPayloadToDebt(change.payload);
              assertRemoteIdentity(
                ownerUserId,
                change.entityId,
                debt.id,
                debt.ownerUserId,
              );
              await debtRepository.save(debt);
            }

            changedResources.add("debts");
            break;
        }
      }

      if (changedResources.has("debts")) await payments.validateBalances(ownerUserId);
      await syncStore.setLastRemoteSequence(ownerUserId, nextCursor);
    });

    emitChanges(changedResources);
  }
}

function canRebaseMemberConflict(
  mutation: SyncMutation,
  result: SyncMutationResult,
): result is SyncMutationResult & { version: number } {
  return (
    mutation.entityType === "member" &&
    mutation.operation === "upsert" &&
    mutation.baseVersion !== null &&
    mutation.attemptCount < 3 &&
    result.status === "conflict" &&
    result.version !== null
  );
}

function describeBlockingFailure(
  failure: SyncMutation | undefined,
): string {
  if (!failure) {
    return "Synchronization is blocked by a conflict or rejected local change.";
  }

  const errorCode = failure.lastErrorCode
    ? ` (${failure.lastErrorCode})`
    : "";
  const detail = failure.lastError
    ? `: ${failure.lastError}`
    : "";

  return `Synchronization is blocked by ${failure.status} ${failure.entityType} ${failure.entityId}${errorCode}${detail}`;
}

function assertBootstrapIdentity(
  entityType: SyncEntityType,
  ownerUserId: string,
  item: SyncBootstrapItem,
  payloadId: string,
  payloadOwnerUserId: string,
  payloadVersion: number | null,
): void {
  if (
    item.entityId !== payloadId ||
    payloadOwnerUserId !== ownerUserId ||
    payloadVersion !== item.version
  ) {
    throw new Error(`Invalid ${entityType} bootstrap payload.`);
  }
}

function assertRemoteIdentity(
  ownerUserId: string,
  changeEntityId: string,
  payloadEntityId: string,
  payloadOwnerUserId: string,
): void {
  if (
    changeEntityId !== payloadEntityId ||
    payloadOwnerUserId !== ownerUserId
  ) {
    throw new Error("Received sync payload with mismatched identity.");
  }
}

function emitChanges(resources: Set<DataResource>): void {
  if (resources.size > 0) {
    emitDataChanged(...resources);
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown sync error.";
}
