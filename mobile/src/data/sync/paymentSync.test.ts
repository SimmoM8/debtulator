import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { SQLiteDatabase } from "expo-sqlite";
import initSqlJs, { type Database } from "sql.js";

import { migrateDatabase } from "@/src/data/sqlite/migrateDatabase";
import { sqliteAdapter } from "@/src/data/sqlite/testDatabase";
import { createMoney } from "@/src/features/currencies/utils/money";
import { deleteDebt, saveDebt } from "@/src/features/debts/data/debtMutations";
import { SqliteDebtDetailsRepository } from "@/src/features/debts/data/SqliteDebtDetailsRepository";
import { buildDebtBalanceSummary } from "@/src/features/debts/model/DebtBalanceSummary";
import { loadPaymentForm } from "@/src/features/payments/operations/loadPaymentForm";
import { planCorrection } from "@/src/features/payments/operations/debtCorrection";
import { calculatePayment, initialEditor } from "@/src/features/payments/model/paymentEditor";
import { SqliteDebtRepository } from "@/src/features/debts/data/SqliteDebtRepository";
import { syncPayloadToDebt } from "@/src/features/debts/utils/debtMapper";
import { SqliteMemberRepository } from "@/src/features/members/data/SqliteMemberRepository";
import { commitPayment } from "@/src/features/payments/data/paymentMutations";
import { SqlitePaymentRepository } from "@/src/features/payments/data/SqlitePaymentRepository";
import { previewPayment } from "@/src/features/payments/model/paymentLedger";

import { draft, hotel, member, now, remote, sek, snapshot } from "./paymentFixture";
import { SqliteSyncStore } from "./SqliteSyncStore";
import { SyncEngine } from "./SyncEngine";
import type { SyncMutation } from "./syncTypes";

jest.mock("expo-crypto", () => ({
  randomUUID: jest.requireActual<typeof import("node:crypto")>("node:crypto").randomUUID,
}));

describe("payment ledger", () => {
  let sqlite: Database;
  let db: SQLiteDatabase;
  let repo: SqlitePaymentRepository;
  let store: SqliteSyncStore;

  beforeEach(async () => {
    const SQL = await initSqlJs();
    sqlite = new SQL.Database();
    db = sqliteAdapter(sqlite);
    await db.execAsync("PRAGMA foreign_keys = ON");
    await migrateDatabase(db);
    store = new SqliteSyncStore(db);
    await store.completeBootstrap("bob", "10");
    await new SqliteMemberRepository(db).save(member);
    await new SqliteDebtRepository(db).save(syncPayloadToDebt(hotel));
    repo = new SqlitePaymentRepository(db);
  });
  afterEach(() => sqlite.close());

  const ledger = (id?: string) => repo.ledger("bob", "sarah", id);
  async function save(input = draft, before: { id: string; version: number } | null = null) {
    const preview = previewPayment(await ledger(before?.id), input, sek);
    return commitPayment(db, "bob", { action: "save", preview, before });
  }

  it("records and edits payments offline before the first sync", async () => {
    const load = (paymentId?: string) => loadPaymentForm(db, "bob", { debtId: "hotel", paymentId, mode: paymentId ? "edit" : "record" });
    await db.execAsync("DELETE FROM sync_state");
    const form = await load();
    const review = (amount: string) => calculatePayment(form, { ...initialEditor(form, draft.paidOn), amount, note: " Private " }, "reverse");
    expect(review("500.01").preview?.credit).toBe("0.01");
    expect(review("100").sharing?.shares).toEqual([]);
    for (const invalid of ["", "0", "-1", "1.123"]) expect(review(invalid).preview).toBeUndefined();
    const preview = review("200,00").preview!;
    expect(preview.direction).toBe("sent");
    const id = await commitPayment(db, "bob", { action: "save", before: null, preview });
    const details = await new SqliteDebtDetailsRepository(db).getById("bob", "hotel");
    expect(details?.debt.money.amount).toBe("500");
    expect(details?.remaining.amount).toBe("300");
    const editing = await load(id);
    expect(editing.ledger.remaining.get("hotel")?.amount).toBe("500");
    expect(editing.payment?.note).toBe("Private");
    const settling = await load();
    const full = calculatePayment(settling, initialEditor({ ...settling, mode: "settle" }, draft.paidOn), "reverse");
    expect(full.preview?.allocations[0].remaining).toBe("0");
    await commitPayment(db, "bob", { action: "save", before: null, preview: full.preview! }, settling);
    await expect(commitPayment(db, "bob", { action: "delete", before: editing.payment! }, editing))
      .rejects.toThrow("debt changed");
    const totals = buildDebtBalanceSummary(await repo.debtsWithBalances("bob"), "SEK");
    expect(totals.youOweCount).toBe(0);
    expect(totals.netBalance.amount).toBe("0");
    expect(await repo.getForDebt("bob", "hotel")).toHaveLength(2);
    expect(await repo.getForDebt("alice", "hotel")).toHaveLength(0);
  });

  it("only sends the agreed revision the user reviewed and handles money received", async () => {
    const debts = new SqliteDebtRepository(db);
    const agreed = syncPayloadToDebt({ ...hotel, direction: "they_owe", agreementStatus: "agreed",
      collaborationId: "pair", agreedRevision: 1 });
    await debts.save(agreed);
    const form = await loadPaymentForm(db, "bob", { debtId: "hotel", mode: "record" });
    const result = calculatePayment(form, { ...initialEditor(form, draft.paidOn), amount: "125" }, "reverse");
    const preview = result.preview!;
    expect(preview.direction).toBe("received");
    expect(result.sharing?.shares).toEqual([{ collaborationId: "pair", agreedRevision: 1 }]);
    const record = () => commitPayment(db, "bob", { action: "save", before: null, preview }, form);
    await debts.save({ ...agreed, agreedRevision: 2 });
    await expect(record()).rejects.toThrow("debt changed");
    expect(await store.getPending("bob")).toHaveLength(0);
    await debts.save(agreed);
    await record();
    const [queued] = await store.getPending("bob");
    expect(JSON.parse(queued.payloadJson!).share).toEqual(result.sharing?.shares);
    expect((await ledger()).net.get("SEK")?.amount).toBe("375");
  });

  it("settles the net only, proposes an exact match and preserves the whole split on edit", async () => {
    const debts = new SqliteDebtRepository(db);
    await debts.save(syncPayloadToDebt({ ...hotel, dueDate: "2026-12-10" }));
    await debts.save(syncPayloadToDebt({ ...hotel, id: "dinner", amount: "200", dueDate: "2026-12-01" }));
    await debts.save(syncPayloadToDebt({ ...hotel, id: "tickets", amount: "100" }));
    await debts.save(syncPayloadToDebt({ ...hotel, id: "groceries", amount: "300", direction: "they_owe" }));
    await debts.save(syncPayloadToDebt({ ...hotel, id: "euro", amount: "15", currency: "EUR" }));
    const form = await loadPaymentForm(db, "bob", { memberId: "sarah", mode: "settle", currency: "SEK" });
    const input = initialEditor(form, draft.paidOn);
    expect(input.amount).toBe("500");
    const result = calculatePayment(form, input, "reverse");
    expect(result.split?.exact).toBe("hotel");
    expect(result.split?.allocations).toEqual([{ debtId: "dinner", amount: "200" }, { debtId: "hotel", amount: "300" }]);
    const priority = calculatePayment(form, { ...input, plan: { method: "priority", priority: "hotel" } }, "reverse");
    expect(priority.split?.allocations).toEqual([{ debtId: "hotel", amount: "500" }]);
    const id = await commitPayment(db, "bob", { action: "save", before: null, preview: result.preview! }, form);
    const after = await ledger();
    expect(after.net.get("SEK")?.amount).toBe("0");
    expect(after.remaining.get("groceries")?.amount).toBe("300");
    expect(after.remaining.get("tickets")?.amount).toBe("100");
    expect(after.remaining.get("hotel")?.amount).toBe("200");
    const edit = await loadPaymentForm(db, "bob", { debtId: "dinner", paymentId: id, mode: "edit" });
    const editor = initialEditor(edit, draft.paidOn);
    expect(editor.plan.custom).toEqual({ dinner: "200", hotel: "300" });
    const changed = calculatePayment(edit, { ...editor, plan: { method: "custom", custom: { hotel: "500" } } }, "reverse");
    await commitPayment(db, "bob", { action: "save", before: edit.payment, preview: changed.preview! }, edit);
    expect((await ledger()).remaining.get("dinner")?.amount).toBe("200");
    expect((await ledger()).remaining.get("hotel")?.amount).toBe("0");
  });

  it("distributes fractional shares deterministically and respects deselected debts", async () => {
    const debts = new SqliteDebtRepository(db);
    for (const id of ["a", "b"]) await debts.save(syncPayloadToDebt({ ...hotel, id }));
    const form = await loadPaymentForm(db, "bob", { memberId: "sarah", mode: "record", currency: "SEK" });
    const initial = initialEditor(form, draft.paidOn);
    const split = (amount: string, excluded: string[]) => calculatePayment(form, {
      ...initial, amount, plan: { method: "proportional", excluded },
    }, "reverse");
    expect(split("0.02", []).split?.allocations).toEqual([
      { debtId: "a", amount: "0.01" }, { debtId: "b", amount: "0.01" },
    ]);
    expect(split("1.01", ["b"]).split?.allocations).toEqual([
      { debtId: "a", amount: "0.51" }, { debtId: "hotel", amount: "0.5" },
    ]);
    expect(split("1100", ["a"]).preview?.credit).toBe("100");
    expect(split("1", ["a", "b", "hotel"]).preview).toBeUndefined();
  });

  it("distinguishes fresh credit, an advance, and an independently repayable reverse debt", async () => {
    const load = () => loadPaymentForm(db, "bob", { memberId: "sarah", mode: "record", currency: "SEK" });
    const form = await load();
    const input = { ...initialEditor(form, draft.paidOn), amount: "600" };
    const transfer = calculatePayment(form, { ...input, overflow: "reverse" }, "reverse").preview!;
    expect(transfer.credit).toBe("0");
    const id = await commitPayment(db, "bob", { action: "save", before: null, preview: transfer }, form);
    const after = await load();
    expect(after.ledger.remaining.get("reverse")?.amount).toBe("100");
    expect(after.ledger.net.get("SEK")?.amount).toBe("100");
    expect(after.payments[0].reverse?.debtId).toBe("reverse");
    const advance = calculatePayment(after, input, "unused");
    expect(advance.preview?.credit).toBe("600");
    await commitPayment(db, "bob", { action: "delete", before: { id, version: 0 } });
    expect((await ledger()).remaining.has("reverse")).toBe(false);
  });

  it("corrects a settled debt atomically and preserves unrelated allocations", async () => {
    const debts = new SqliteDebtRepository(db);
    await debts.save(syncPayloadToDebt({ ...hotel, id: "dinner", amount: "250" }));
    const id = await save({ ...draft, money: createMoney("550", "SEK"), allocations: [
      { debtId: "hotel", amount: "500" }, { debtId: "dinner", amount: "50" },
    ] });
    const before = (await debts.getById("bob", "hotel"))!;
    const reduced = { ...before, money: createMoney("350", "SEK") };
    const plan = (await planCorrection(db, "bob", before, reduced, "credit"))!;
    await saveDebt(db, "bob", reduced, before, { resolution: "credit", signature: plan.signature });
    expect((await repo.getById("bob", id))?.credit).toBe("150");
    expect((await ledger()).remaining.get("dinner")?.amount).toBe("200");
    const current = (await debts.getById("bob", "hotel"))!;
    const removal = (await planCorrection(db, "bob", current, null, "redistribute"))!;
    await expect(deleteDebt(db, "bob", current, { resolution: "redistribute", signature: "stale" })).rejects.toThrow();
    expect((await repo.getById("bob", id))?.version).toBe(1);
    await deleteDebt(db, "bob", current, { resolution: "redistribute", signature: removal.signature });
    const saved = await repo.getById("bob", id);
    expect(saved?.allocations).toEqual([{ debtId: "dinner", amount: "250" }]);
    expect(saved?.credit).toBe("300");
    expect(saved?.money.amount).toBe("550");
    const queue = await store.getPending("bob");
    expect(queue).toHaveLength(3);
    expect(JSON.parse(queue[2].payloadJson!).paymentCorrections).toHaveLength(1);
  });

  it("removes the v11 switch without losing sync progress or offline payments", async () => {
    const id = await save();
    const queued = await store.getPending("bob");
    await db.execAsync(`
      ALTER TABLE sync_state ADD COLUMN payments_enabled INTEGER NOT NULL DEFAULT 0
        CHECK (payments_enabled IN (0, 1));
      INSERT INTO sync_state VALUES ('alice', '23', 1, 1);
      PRAGMA user_version = 11;
    `);
    await migrateDatabase(db);
    await migrateDatabase(db);
    expect(await db.getAllAsync("SELECT * FROM sync_state ORDER BY owner_user_id")).toEqual([
      { owner_user_id: "alice", last_remote_sequence: "23", bootstrap_completed: 1 },
      { owner_user_id: "bob", last_remote_sequence: "10", bootstrap_completed: 1 },
    ]);
    expect(await store.getPending("bob")).toEqual(queued);
    const form = await loadPaymentForm(db, "bob", { memberId: "sarah", mode: "record", currency: "SEK" });
    expect(form.ledger.remaining.get("hotel")?.amount).toBe("300");
    expect(form.payments[0].id).toBe(id);
  });

  it("preserves v7 debt amounts, row order and failed outbox entries across upgrade", async () => {
    await db.execAsync(`
      DROP TABLE payment_allocations;
      DROP TABLE payments;
      DROP TABLE payment_revisions;
      DROP INDEX debts_owner_id_unique;
      DROP TABLE sync_outbox;
      CREATE TABLE sync_outbox (
        id TEXT PRIMARY KEY, owner_user_id TEXT, entity_type TEXT CHECK(entity_type IN ('member','debt')),
        entity_id TEXT, operation TEXT, payload_json TEXT, created_at TEXT, attempt_count INTEGER,
        last_error TEXT, base_version INTEGER, status TEXT, last_error_code TEXT
      );
      INSERT INTO sync_outbox VALUES ('z','bob','debt','hotel','upsert','{}','t',2,'stale',0,'conflict','VERSION_CONFLICT');
      INSERT INTO sync_outbox VALUES ('a','bob','member','sarah','upsert','{}','t',0,NULL,0,'pending',NULL);
      PRAGMA user_version = 7;
    `);
    const rows = await db.getAllAsync("SELECT rowid, * FROM sync_outbox ORDER BY rowid");
    await migrateDatabase(db);
    await migrateDatabase(db);
    expect(await db.getAllAsync("SELECT rowid, * FROM sync_outbox ORDER BY rowid")).toEqual(rows);
    expect((await ledger()).remaining.get("hotel")?.amount).toBe("500");
    await save();
    expect((await store.getPending("bob")).map(m => m.id)).toEqual(["a"]);
  });

  it("edits replace the old split, deletion restores principal and the full history survives", async () => {
    const id = await save();
    expect((await ledger()).remaining.get("hotel")?.amount).toBe("300");
    expect(await repo.getById("alice", id)).toBeNull();
    await expect(deleteDebt(db, "bob", syncPayloadToDebt(hotel))).rejects.toThrow("payments");
    await save({ ...draft, money: createMoney("150", "SEK"),
      allocations: [{ debtId: "hotel", amount: "150" }] }, { id, version: 0 });
    expect((await ledger()).remaining.get("hotel")?.amount).toBe("350");
    await expect(save(draft, { id, version: 0 })).rejects.toThrow("changed");
    await commitPayment(db, "bob", { action: "delete", before: { id, version: 1 } });
    expect((await ledger()).remaining.get("hotel")?.amount).toBe("500");
    expect(await db.getAllAsync("SELECT version, deleted FROM payment_revisions ORDER BY version"))
      .toEqual([{ version: 0, deleted: 0 }, { version: 1, deleted: 0 }, { version: 2, deleted: 1 }]);
    const sent: SyncMutation[] = [];
    await new SyncEngine(db, { ...remote, pushMutation: async (mutation: SyncMutation) => {
      sent.push(mutation);
      return { ...mutation, status: "applied", version: sent.length - 1 };
    } } as never).sync("bob");
    expect(sent.map(m => [m.operation, m.baseVersion])).toEqual([["upsert", null], ["upsert", 0], ["delete", 1]]);
    expect(await store.getPending("bob")).toHaveLength(0);
  });

  it("keeps credit separate from a real transfer and never nets currencies together", async () => {
    const debts = new SqliteDebtRepository(db);
    await debts.save(syncPayloadToDebt({ ...hotel, id: "euros", currency: "EUR", amount: "0.01" }));
    await save({ ...draft, allocations: [], credit: "200" });
    await save({ ...draft, money: createMoney("300", "SEK"), allocations: [{ debtId: "hotel", amount: "300" }] });
    const result = await ledger();
    expect(result.net.get("SEK")?.amount).toBe("0");
    expect(result.net.get("EUR")?.amount).toBe("-0.01");
    expect(result.remaining.get("hotel")?.amount).toBe("200");
    expect((await repo.getForMember("bob", "sarah")).map(p => p.money.amount).sort()).toEqual(["200", "300"]);
  });

  it("sends an offline reversal before a later correction to the debt amount", async () => {
    const id = await save();
    await commitPayment(db, "bob", { action: "delete", before: { id, version: 0 } });
    const before = syncPayloadToDebt(hotel);
    await saveDebt(db, "bob", { ...before, money: createMoney("100", "SEK") }, before);
    const sent: string[] = [];
    await new SyncEngine(db, { ...remote, pushMutation: async (m: SyncMutation) => {
      sent.push(m.entityType + "/" + m.operation);
      return { ...m, status: "applied", version: (m.baseVersion ?? -1) + 1 };
    } } as never).sync("bob");
    expect(sent).toEqual(["payment/upsert", "payment/delete", "debt/upsert"]);
    expect((await ledger()).remaining.get("hotel")?.amount).toBe("100");
  });

  it("splits 500 across dinner and hotel without cancelling the opposing debt", async () => {
    const debts = new SqliteDebtRepository(db);
    await debts.save(syncPayloadToDebt({ ...hotel, id: "dinner", amount: "200" }));
    await debts.save(syncPayloadToDebt({ ...hotel, id: "tickets", amount: "100" }));
    await debts.save(syncPayloadToDebt({ ...hotel, id: "groceries", direction: "they_owe", amount: "300" }));
    await save({ ...draft, money: createMoney("500", "SEK"), allocations: [
      { debtId: "dinner", amount: "200" }, { debtId: "hotel", amount: "300" },
    ] });
    const result = await ledger();
    expect(result.remaining.get("dinner")?.amount).toBe("0");
    expect(result.remaining.get("groceries")?.amount).toBe("300");
    expect(result.remaining.get("hotel")?.amount).toBe("200");
    expect(result.remaining.get("tickets")?.amount).toBe("100");
    expect(result.net.get("SEK")?.amount).toBe("0");
    await save({ ...draft, direction: "received", allocations: [{ debtId: "groceries", amount: "200" }] });
    expect((await ledger()).net.get("SEK")?.amount).toBe("-200");
  });

  it("rejects stale previews and invalid amounts before writing anything", async () => {
    const available = await ledger();
    const preview = previewPayment(available, draft, sek);
    for (const bad of [
      { ...draft, credit: "1" }, { ...draft, credit: "-1" },
      { ...draft, money: createMoney("200.001", "SEK") },
      { ...draft, memberId: "other" }, { ...draft, direction: "received" as const },
      { ...draft, allocations: [...draft.allocations, ...draft.allocations] },
    ]) expect(() => previewPayment(available, bad, sek)).toThrow();
    await save();
    await expect(commitPayment(db, "bob", { action: "save", before: null, preview }))
      .rejects.toThrow("balances changed");
    expect(await store.getPending("bob")).toHaveLength(1);
  });

  it("rolls back payment, history and split if the queue cannot be written", async () => {
    await db.execAsync("CREATE TRIGGER fail BEFORE INSERT ON sync_outbox BEGIN SELECT RAISE(ABORT,'offline'); END;");
    await expect(save()).rejects.toThrow("offline");
    expect(await repo.getForMember("bob", "sarah")).toEqual([]);
    expect(await db.getAllAsync("SELECT * FROM payment_revisions")).toEqual([]);
    expect((await ledger()).remaining.get("hotel")?.amount).toBe("500");
  });

  it("retries the same transfer after an interrupted push, then rebuilds from the confirmed snapshot", async () => {
    const id = await save();
    const [queued] = await store.getPending("bob");
    await store.requireBootstrap("bob");
    let attempts = 0;
    const engine = new SyncEngine(db, {
      ...remote,
      async pushMutation(m: SyncMutation) {
        expect(m.id).toBe(queued.id);
        expect(m.payloadJson).toBe(queued.payloadJson);
        if (!attempts++) throw new Error("interrupted");
        return { ...m, version: 0, status: "applied" };
      },
      startBootstrap: async () => ({ cursor: "10", entityTypes: ["member", "debt", "payment"] }),
      getBootstrapPage: async (type: string) => {
        const payload = type === "member" ? member : type === "debt" ? hotel : { ...snapshot, id };
        return { items: [{ entityId: payload.id, version: 0, payload }], hasMore: false };
      },
    } as never);
    await expect(engine.sync("bob")).rejects.toThrow("interrupted");
    expect((await ledger()).remaining.get("hotel")?.amount).toBe("300");
    await engine.sync("bob");
    expect(await store.getPending("bob")).toHaveLength(0);
    expect((await ledger()).remaining.get("hotel")?.amount).toBe("300");
    expect(await db.getAllAsync("SELECT * FROM payment_revisions")).toHaveLength(1);
  });

  it("applies remote changes once and rolls back an invalid page with its cursor", async () => {
    const pull = (sequence: string, operation: string, payload: unknown) =>
      new SyncEngine(db, {
        ...remote,
        getChangesAfter: async () => ({
          changes: [{ entityId: "one", entityType: "payment", operation, payload, sequence, changedAt: now }],
          nextCursor: sequence, hasMore: false,
        }),
      } as never).sync("bob");
    await pull("11", "upsert", snapshot);
    await pull("12", "upsert", snapshot);
    expect((await ledger()).remaining.get("hotel")?.amount).toBe("300");
    await expect(pull("13", "upsert", { ...snapshot, ownerUserId: "alice" })).rejects.toThrow();
    await expect(pull("13", "upsert", { ...snapshot, version: 1, amount: "501",
      allocations: [{ debtId: "hotel", amount: "501" }] })).rejects.toThrow("exceeds");
    expect(await store.getLastRemoteSequence("bob")).toBe("12");
    expect((await ledger()).remaining.get("hotel")?.amount).toBe("300");
    await pull("13", "delete", null);
    await pull("14", "upsert", snapshot);
    expect((await ledger()).remaining.get("hotel")?.amount).toBe("500");
    expect(await db.getAllAsync("SELECT * FROM payment_revisions")).toHaveLength(2);
  });

  it("preserves exact amounts beyond floating point range and across multiple transfers", async () => {
    const debts = new SqliteDebtRepository(db);
    await debts.save(syncPayloadToDebt({ ...hotel, amount: "9007199254740993.03" }));
    for (const amount of ["9007199254740993.01", "0.02"]) {
      await save({ ...draft, money: createMoney(amount, "SEK"), allocations: [{ debtId: "hotel", amount }] });
    }
    expect((await ledger()).remaining.get("hotel")?.amount).toBe("0");
    expect((await debts.getById("bob", "hotel"))?.money.amount).toBe("9007199254740993.03");
  });

  it("refuses a legacy restore that would erase confirmed payments", async () => {
    await save();
    await store.requireBootstrap("bob");
    await expect(new SyncEngine(db, {
      ...remote,
      pushMutation: async (m: SyncMutation) => ({ ...m, version: 0, status: "applied" }),
      startBootstrap: async () => ({ cursor: "10", entityTypes: ["member", "debt"] }),
      getBootstrapPage: async () => ({ items: [], hasMore: false }),
    } as never).sync("bob")).rejects.toThrow("cannot restore");
    expect((await ledger()).remaining.get("hotel")?.amount).toBe("300");
  });

  it("keeps a rejected split and subsequent work for review instead of rebasing", async () => {
    const id = await save();
    await save(draft, { id, version: 0 });
    let calls = 0;
    const engine = new SyncEngine(db, { ...remote, pushMutation: async (m: SyncMutation) => {
      calls++;
      return { ...m, status: "conflict", errorCode: "VERSION_CONFLICT", message: "New balance" };
    } } as never);
    await expect(engine.sync("bob")).rejects.toThrow("New balance");
    await expect(engine.sync("bob")).rejects.toThrow();
    expect(calls).toBe(1);
    expect(await store.getBlockingFailures("bob")).toHaveLength(1);
    expect((await repo.getById("bob", id))?.version).toBe(1);
  });
});
