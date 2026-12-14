import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { SQLiteDatabase } from "expo-sqlite";
import initSqlJs, { type Database } from "sql.js";

import { migrateDatabase } from "@/src/data/sqlite/migrateDatabase";
import { sqliteAdapter } from "@/src/data/sqlite/testDatabase";
import { deleteDebt } from "@/src/features/debts/data/debtMutations";
import { SqliteDebtRepository } from "@/src/features/debts/data/SqliteDebtRepository";
import { syncPayloadToDebt } from "@/src/features/debts/utils/debtMapper";
import { SqliteMemberRepository } from "@/src/features/members/data/SqliteMemberRepository";
import { commitPayment } from "@/src/features/payments/data/paymentMutations";
import { SqlitePaymentRepository } from "@/src/features/payments/data/SqlitePaymentRepository";
import { previewPayment } from "@/src/features/payments/model/paymentLedger";
import { planCorrection } from "@/src/features/payments/operations/debtCorrection";

import { resolvePaymentConflict, reviewPaymentConflict } from "./paymentConflict";
import { draft, hotel, member, remote, sek, snapshot } from "./paymentFixture";
import { dismissRecovery, recoveryNotes } from "./paymentRecoveryQueue";
import { SqliteSyncStore } from "./SqliteSyncStore";
import { SyncEngine } from "./SyncEngine";
import type { SyncEntityType } from "./syncTypes";

jest.mock("expo-crypto", () => ({
  randomUUID: jest.requireActual<typeof import("node:crypto")>("node:crypto").randomUUID,
}));

function server(payments: typeof snapshot[] = [], cursor = "10") {
  const rows = { member: [member], debt: [hotel], payment: payments };
  const entityTypes: SyncEntityType[] = ["member", "debt", "payment"];
  return {
    ...remote,
    getChangesAfter: async () => ({ ...await remote.getChangesAfter(), paymentsEnabled: true }),
    startBootstrap: async () => ({ cursor, entityTypes }),
    getBootstrapPage: async (entityType: SyncEntityType) => ({
      entityType, hasMore: false, nextAfterId: null,
      items: rows[entityType].map(payload => ({ entityId: payload.id, version: payload.version, payload })),
    }),
  };
}

describe("reviewing blocked payments", () => {
  let sqlite: Database;
  let db: SQLiteDatabase;
  let store: SqliteSyncStore;
  let repo: SqlitePaymentRepository;
  let id: string;
  let mutation: string;
  async function save(before: { id: string; version: number } | null = null) {
    const ledger = await repo.ledger("bob", "sarah", before?.id);
    return commitPayment(db, "bob", { action: "save", before, preview: previewPayment(ledger, draft, sek) });
  }

  beforeEach(async () => {
    const SQL = await initSqlJs();
    sqlite = new SQL.Database();
    db = sqliteAdapter(sqlite);
    await db.execAsync("PRAGMA foreign_keys = ON");
    await migrateDatabase(db);
    store = new SqliteSyncStore(db);
    await store.completeBootstrap("bob", "10");
    await db.execAsync("UPDATE sync_state SET payments_enabled = 1");
    await new SqliteMemberRepository(db).save(member);
    await new SqliteDebtRepository(db).save(syncPayloadToDebt(hotel));
    repo = new SqlitePaymentRepository(db);
    id = await save();
    mutation = (await store.getPending("bob"))[0].id;
    await store.markConflict(mutation, "VERSION_CONFLICT", "Balance changed");
  });
  afterEach(() => sqlite.close());

  it("only refreshes availability on a confirmed retry and never replays the conflict receipt", async () => {
    const gateway = server([snapshot]);
    const review = await reviewPaymentConflict(db, gateway, "bob", mutation);
    expect(review.retry?.summary).toContain("300 → 100");
    expect(review.retry?.summary).toContain("duplicate");
    await resolvePaymentConflict(db, gateway, review, "retry");
    const [queued] = await store.getPending("bob");
    expect(queued.id).not.toBe(mutation);
    expect(queued.entityId).toBe(id);
    expect(JSON.parse(queued.payloadJson!)).toMatchObject({
      amount: "200", allocations: [{ debtId: "hotel", amount: "200", available: "300" }],
    });
    expect(JSON.parse(queued.payloadJson!)).not.toHaveProperty("share");
    await expect(resolvePaymentConflict(db, gateway, review, "retry")).rejects.toThrow();
  });

  it("refuses a different account, a concurrent server change and edits made while reviewing", async () => {
    const review = await reviewPaymentConflict(db, server(), "bob", mutation);
    await expect(reviewPaymentConflict(db, server(), "alice", mutation)).rejects.toThrow("account");
    await expect(resolvePaymentConflict(db, server([snapshot], "11"), review, "restore")).rejects.toThrow("changed");
    await save({ id, version: 0 });
    await expect(resolvePaymentConflict(db, server(), review, "restore")).rejects.toThrow("changed");
    expect(await store.getFinancialQueue("bob")).toHaveLength(2);
    expect(await recoveryNotes(db, "bob")).toHaveLength(0);
  });

  it("ignores another account’s cursor advance but stops when a page changes during review", async () => {
    const review = await reviewPaymentConflict(db, server([snapshot]), "bob", mutation);
    await expect(reviewPaymentConflict(db, {
      ...server(), getChangesAfter: async () => ({ ...await remote.getChangesAfter(), hasMore: true }),
    }, "bob", mutation)).rejects.toThrow("changed");
    await resolvePaymentConflict(db, server([snapshot], "16"), review, "retry");
    expect(await store.getPending("bob")).toHaveLength(1);
  });

  it("archives the full offline chain, preserves unrelated work and restores the server revision", async () => {
    await save({ id, version: 0 });
    const independent = await save();
    const gateway = server([{ ...snapshot, id, note: "Other device" }]);
    const review = await reviewPaymentConflict(db, gateway, "bob", mutation);
    expect(review.count).toBe(2);
    expect(review.retry).toBeUndefined();
    await resolvePaymentConflict(db, gateway, review, "restore");
    expect((await store.getPending("bob")).map(m => m.entityId)).toEqual([independent]);
    expect(await recoveryNotes(db, "alice")).toHaveLength(0);
    expect(await store.isBootstrapCompleted("bob")).toBe(false);
    await expect(save({ id, version: 1 })).rejects.toThrow("restoring");
    const [pending] = await store.getPending("bob");
    await store.markApplied(pending, 0);
    await new SyncEngine(db, server([{ ...snapshot, id, note: "Other device" },
      { ...snapshot, id: independent }]) as never).sync("bob");
    expect((await repo.getById("bob", id))?.note).toBe("Other device");
    expect((await recoveryNotes(db, "bob"))[0]).toMatchObject({ restored: 1, summary: expect.stringContaining("Dinner") });
    expect(await db.getFirstAsync("SELECT json_array_length(revisions_json) AS n FROM payment_recovery")).toEqual({ n: 2 });
    await dismissRecovery(db, "bob", mutation);
    expect(await recoveryNotes(db, "bob")).toHaveLength(0);
  });

  it("never redistributes an oversized payment or removes half of a later debt correction", async () => {
    const gateway = server([{ ...snapshot, amount: "400", allocations: [{ debtId: "hotel", amount: "400" }] }]);
    const initial = await reviewPaymentConflict(db, gateway, "bob", mutation);
    expect(initial.retry).toBeUndefined();
    const debt = syncPayloadToDebt(hotel);
    const plan = (await planCorrection(db, "bob", debt, null, "credit"))!;
    await deleteDebt(db, "bob", debt, { resolution: "credit", signature: plan.signature });
    const review = await reviewPaymentConflict(db, gateway, "bob", mutation);
    expect(review.count).toBe(2);
    expect(review.summary).toContain("Delete Hotel");
    expect(review.summary).toContain("Credit · 200");
    await db.execAsync("CREATE TRIGGER fail BEFORE DELETE ON sync_outbox BEGIN SELECT RAISE(ABORT, 'disk error'); END");
    await expect(resolvePaymentConflict(db, gateway, review, "restore")).rejects.toThrow("disk error");
    expect(await store.getFinancialQueue("bob")).toHaveLength(2);
    expect(await recoveryNotes(db, "bob")).toHaveLength(0);
    expect(await db.getAllAsync("SELECT * FROM payment_revisions")).toHaveLength(2);
  });
});
