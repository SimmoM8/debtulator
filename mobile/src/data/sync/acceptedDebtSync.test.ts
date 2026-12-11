import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { SQLiteDatabase } from "expo-sqlite";
import initSqlJs, { type BindParams, type Database } from "sql.js";

import { createSchema } from "@/src/data/sqlite/createSchema";
import { subscribeToDataChanges } from "@/src/data/sqlite/dataChanges";
import { SqliteDebtRepository } from "@/src/features/debts/data/SqliteDebtRepository";
import { buildDebtsScreenModel } from "@/src/features/debts/model/DebtsScreenModel";
import { acceptDebtRequest } from "@/src/features/debts/operations/respondToDebtRequest";
import { SqliteMemberRepository } from "@/src/features/members/data/SqliteMemberRepository";
import { memberToCreateSyncPayload } from "@/src/features/members/utils/memberMapper";

import { SqliteSyncStore } from "./SqliteSyncStore";
import { SyncEngine } from "./SyncEngine";
import { subscribeToSyncRequests } from "./syncSignal";
import type { SyncMutation } from "./syncTypes";

jest.mock("expo-crypto", () => ({
  randomUUID: jest.requireActual<typeof import("node:crypto")>("node:crypto").randomUUID,
}));

// Use the app's schema and queries, replacing just the Expo native bridge.
function sqliteAdapter(sqlite: Database): SQLiteDatabase {
  function rows(sql: string, args: BindParams = []) {
    const result = sqlite.exec(sql, args)[0];
    return result?.values.map((row) =>
      Object.fromEntries(result.columns.map((key, index) => [key, row[index]])),
    ) ?? [];
  }

  const db = {
    execAsync: async (sql: string) => sqlite.exec(sql),
    runAsync: async (sql: string, args: BindParams) => {
      sqlite.run(sql, args);
      return { changes: sqlite.getRowsModified() };
    },
    getFirstAsync: async (sql: string, args: BindParams) => rows(sql, args)[0] ?? null,
    getAllAsync: async (sql: string, args: BindParams) => rows(sql, args),
    async withExclusiveTransactionAsync(task: (tx: SQLiteDatabase) => Promise<void>) {
      sqlite.run("BEGIN");
      try {
        await task(db);
        sqlite.run("COMMIT");
      } catch (error) {
        sqlite.run("ROLLBACK");
        throw error;
      }
    },
  } as unknown as SQLiteDatabase;
  return db;
}

const createdAt = "2026-12-11T10:35:34.000Z";
const member = {
  id: "local", ownerUserId: "bob", displayName: "Charlie", linkedUserId: null,
  createdAt, updatedAt: createdAt, version: null,
};
const privateDebt = {
  memberId: "local", direction: "they_owe", amount: "8.5", currency: "SEK",
  title: "Movie", dueDate: null, createdAt,
};
const acceptedDebt = {
  id: "recipient-debt", ownerUserId: "bob", memberId: "linked",
  direction: "you_owe", amount: "125.5", currency: "SEK", title: "Dinner",
  dueDate: null, createdAt, updatedAt: createdAt, version: 0,
  agreementStatus: "agreed", collaborationId: "shared", agreedRevision: 1,
};

describe("accepted debt synchronization", () => {
  let sqlite: Database;
  let db: SQLiteDatabase;
  let store: SqliteSyncStore;

  beforeEach(async () => {
    const SQL = await initSqlJs();
    sqlite = new SQL.Database();
    db = sqliteAdapter(sqlite);
    await createSchema(db);
    store = new SqliteSyncStore(db);
    await store.completeBootstrap("bob", "24");
    const members = new SqliteMemberRepository(db);
    await members.save(member);
    await members.save({
      ...member, id: "linked", displayName: "Alice", linkedUserId: "alice", version: 1,
    });
    await db.runAsync(`
      INSERT INTO debts (id, owner_user_id, member_id, direction, amount,
                         currency_code, title, created_at, updated_at)
      VALUES ('private', 'bob', 'local', 'they_owe', '8.5', 'SEK', 'Movie', ?, ?)
    `, [createdAt, createdAt]);
  });

  afterEach(() => sqlite.close());

  it("keeps the creation timestamp on new members and omits it from renames", async () => {
    const payload = memberToCreateSyncPayload(member);
    expect(payload).toEqual({ displayName: "Charlie", createdAt });
    await store.enqueue({
      id: "new", ownerUserId: "bob", entityType: "member", entityId: member.id,
      operation: "upsert", baseVersion: null, payload, createdAt,
    });
    await store.enqueue({
      id: "update", ownerUserId: "bob", entityType: "member", entityId: "linked",
      operation: "upsert", baseVersion: 1, payload, createdAt,
    });
    await store.repairNonWritableTimestampPayloads("bob");
    const [create, update] = await store.getPending("bob");
    expect(create.id).toBe("new");
    expect(JSON.parse(create.payloadJson!)).toEqual(payload);
    expect(JSON.parse(update.payloadJson!)).toEqual({ displayName: "Charlie" });
  });

  it("leaves other members' debts, versioned updates and conflicts for review", async () => {
    await store.enqueue({
      id: "new", ownerUserId: "bob", entityType: "member", entityId: member.id,
      operation: "upsert", baseVersion: null, payload: memberToCreateSyncPayload(member), createdAt,
    });
    const [create] = await store.getPending("bob");
    const debt = {
      ownerUserId: "bob", entityType: "debt", entityId: "private",
      operation: "upsert", baseVersion: null, payload: privateDebt, createdAt,
    } as const;
    await store.enqueue({ ...debt, id: "unrelated", payload: { ...privateDebt, memberId: "linked" } });
    await store.enqueue({ ...debt, id: "update", baseVersion: 1 });
    await store.enqueue({ ...debt, id: "conflict", baseVersion: 1 });
    await store.markRejected("unrelated", "MEMBER_NOT_FOUND", "Missing member");
    await store.markRejected("update", "MEMBER_NOT_FOUND", "Missing member");
    await store.markConflict("conflict", "VERSION_CONFLICT", "Version changed");

    await store.markApplied(create, 0);

    expect(await store.getPending("bob")).toEqual([]);
    expect((await store.getBlockingFailures("bob")).map((row) => row.id))
      .toEqual(["conflict", "unrelated", "update"]);
  });

  it("recovers a rejected member, rename and dependent debt before pulling the recipient's debt", async () => {
    for (const [id, displayName, time] of [
      ["create", "Charles", createdAt],
      ["rename", "Charlie", "2026-12-11T10:44:56.000Z"],
    ]) {
      await store.enqueue({
        id, ownerUserId: "bob", entityType: "member", entityId: member.id,
        operation: "upsert", baseVersion: null, payload: { displayName }, createdAt: time,
      });
      await store.markRejected(id, "INVALID_PAYLOAD", "Field 'createdAt' must be a string.");
    }
    await store.enqueue({
      id: "debt", ownerUserId: "bob", entityType: "debt", entityId: "private",
      operation: "upsert", baseVersion: null, payload: privateDebt, createdAt,
    });
    await store.markRejected("debt", "MEMBER_NOT_FOUND", "The selected member does not exist.");

    const postVoid = jest.fn(async () => undefined);
    const pushed: SyncMutation[] = [];
    const engine = new SyncEngine(db, {
      async pushMutation(mutation: SyncMutation) {
        pushed.push(mutation);
        return { ...mutation, status: "applied", version: mutation.baseVersion === null ? 0 : 1 };
      },
      getCurrencyCatalogue: async () => [
        { code: "SEK", name: "Krona", symbol: "kr", decimalPlaces: 2, enabled: true, displayOrder: 1 },
      ],
      getProfile: async () => ({
        userId: "bob", username: "bob", name: "Bob", phoneNumber: null, baseCurrencyCode: "SEK",
      }),
      getLinkedAccountSummaries: async () => [{ linkedUserId: "alice", username: "alice" }],
      async getChangesAfter(cursor: string) {
        expect(postVoid).toHaveBeenCalledWith("/api/v1/agreements/requests/request/accept");
        const change = {
          sequence: "28", entityType: "debt", entityId: acceptedDebt.id,
          operation: "upsert", payload: acceptedDebt, changedAt: createdAt,
        };
        return { changes: cursor === "24" ? [change] : [], nextCursor: "28", hasMore: false };
      },
    } as never);

    const unsubscribeSync = subscribeToSyncRequests(() => engine.sync("bob"));
    const refreshed = jest.fn();
    const unsubscribe = subscribeToDataChanges((resources) => {
      if (resources.has("debts")) refreshed();
    });
    try {
      await acceptDebtRequest({ postVoid } as never, "request");
      expect(refreshed).toHaveBeenCalledTimes(1);
      expect(await store.getLastRemoteSequence("bob")).toBe("28");
      await engine.sync("bob");
    } finally {
      unsubscribe();
      unsubscribeSync();
    }

    expect(pushed.map(({ baseVersion, payloadJson }) => [baseVersion, JSON.parse(payloadJson!)])).toEqual([
      [null, { displayName: "Charles", createdAt }],
      [0, { displayName: "Charlie" }],
      [null, privateDebt],
    ]);
    expect(new Set(["create", "rename", "debt", ...pushed.map((row) => row.id)]).size).toBe(6);
    expect(await store.getBlockingFailures("bob")).toEqual([]);

    const model = buildDebtsScreenModel(
      await new SqliteDebtRepository(db).getAllByOwner("bob"),
      await new SqliteMemberRepository(db).getAllByOwner("bob"),
      "SEK",
    );
    expect(model.items).toHaveLength(2);
    expect(model.items).toContainEqual(expect.objectContaining({
      id: acceptedDebt.id, person: "Alice", direction: "you_owe", agreementStatus: "agreed",
    }));
    expect(model.youOwe.amount).toBe("125.5");
    expect(model.theyOwe.amount).toBe("8.5");
  });
});
