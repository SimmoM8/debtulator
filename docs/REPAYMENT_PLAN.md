# Debt editing and repayment implementation plan

Stage 1 local review · 14 December 2026 · based on `33ee348`

The [product decisions](REPAYMENT_DESIGN.md) describe what the user sees. Stage 1 covers debt editing and deletion. The following payment stages are proposals.

## How to explain one edit

Suppose Sarah and I agree on 500 kr for dinner. We each have a debt row. The server links those rows and keeps the last amount we agreed on. I can rename mine privately. If I change it to 600 kr, I see 600 kr immediately. Sarah still sees 500 kr until she accepts. If she declines, I keep my 600 kr entry and can see we disagree.

| Step | Where to look | What happens |
|---|---|---|
| 1. Open | [DebtDetailsScreen](../mobile/src/features/debts/screens/DebtDetailsScreen.tsx) → [EditDebtScreen](../mobile/src/features/debts/screens/EditDebtScreen.tsx) | The menu passes the debt ID. The editor reads the signed-in owner’s copy and fills the form once. |
| 2. Review | [DebtFormProvider](../mobile/src/features/debts/state/DebtFormProvider.tsx) and [DebtFormScreen](../mobile/src/features/debts/screens/DebtFormScreen.tsx) | Create and edit share a form. The draft is temporary. Compare it with the original before saving. Cancel leaves the stored debt untouched. |
| 3. Save | [useDebtMutation](../mobile/src/features/debts/hooks/useDebtMutation.ts) → [debtMutations](../mobile/src/features/debts/data/debtMutations.ts) | SQLite rechecks ownership, the original record and the member lock. It saves the debt and queues the change in one transaction. If either write fails, both roll back. |
| 4. Sync | [SyncEngine](../mobile/src/data/sync/SyncEngine.ts) → [DebtService](../backend/src/main/java/com/debtulator/backend/debts/DebtService.java) | The phone sends the queued change with its previous version. The server checks ownership, version and terms again. A stale change needs review. |
| 5. Agree | [AgreementService](../backend/src/main/java/com/debtulator/backend/agreements/AgreementService.java) | A rename leaves the original proposal title intact. Financial changes can replace a pending request. Acceptance updates shared terms while preserving each person’s own title. |

**Two counters matter.** The debt version identifies the owner’s latest saved server copy. The agreed revision identifies the terms both people last accepted. A rename advances the first counter. Accepting new terms advances the second. A debt that has been agreed cannot be reassigned to another member.

**Deletion.** SQLite marks the row deleted and hides it. For an agreed debt between linked members, the other person gets a cancellation request. Declining keeps their debt visible and marks the disagreement. No payment is recorded. If another device changed the debt before deletion reached the server, review its latest values and keep the updated debt to withdraw the stale deletion.

**Release boundary.** Deploy the server changes and [Flyway V15](../backend/src/main/resources/db/migration/V15__retain_debt_revisions.sql) before enabling the updated client against shared data. V15 stores superseded versions from that point forward. It cannot reconstruct earlier revisions. [SQLite v7](../mobile/src/data/sqlite/migrateDatabase.ts) adds the deletion marker on first open. Older local builds capped at v6 cannot reopen a migrated database. Use a disposable test install for rollback testing.

**Review checkpoint.** Try a title change, a financial change and a cancellation with two test accounts. Check the recipient’s view before and after each response. The [mobile tests](../mobile/src/data/sync/acceptedDebtSync.test.ts) exercise SQLite and a simulated remote. The [server tests](../backend/src/test/java/com/debtulator/backend/agreements/AgreementServiceIntegrationTest.java) exercise real PostgreSQL in a container. A connected two-device check remains separate.

## Proposed ledger structure

| Record | Responsibility |
|---|---|
| Debt | Keep its identity, terms, owner, member, original currency and agreement references. Retain prior terms when corrected. |
| Payment | Record one actual transfer with owner, member, direction, amount, currency, payment date, optional private note and version. |
| Allocation | Link a payment to a debt with the exact amount applied. Many debts can share a payment and vice versa. |
| Overpayment | Leave the remainder on the payment as credit or link it to a reverse debt. Count it once. |
| Forgiveness | Record a separate reduction with its own amount and agreement state. Never add it to money repaid. |
| Revisions and requests | Retain previous values and splits, actor, time, correction reason where supplied and approval outcomes. Keep private records separate from the shared proposal. |

Derive outstanding amounts from current terms less active allocations and forgiveness. Exclude cancelled debts from active balances. A payment must equal its allocations plus any remaining credit and any amount accounted for by a reverse debt. Preserve the full payment amount when splitting it. Never consume existing credit in a new payment. Calculate net balances per currency, including credit once. A zero net balance does not close individual debts.

## One save, from preview to sync

1. **Mobile.** Reuse the debt and member screens. Put the payment form, draft and allocation rules in a payments feature following the existing model, data, hooks, operations and screens structure. Keep the split calculation independent of UI and storage. Use the existing exact money utilities. For proportional splits, distribute leftover minor units by largest fractional remainder with a stable debt ID tie-break. Reuse the same examples in mobile and backend tests.
2. **Local backend.** Follow the [debt write transaction](../mobile/src/features/debts/data/debtMutations.ts). Recheck the affected balances and versions inside one SQLite transaction. Write the payment, split, related corrections, history and outbox entry together. Notify readers after commit. If the preview changed, retain the draft and show the difference before saving.
3. **Remote.** Submit the complete change as one versioned mutation with a stable retry ID. Validate ownership, direction, currency, precision and available balances server-side. Lock affected records in a consistent order. Commit all effects together, including changes to multiple payments released by a debt correction. Reject stale changes without automatically redistributing money. Preserve the user’s local record for review.
4. **Linked members.** A payment request can cover multiple agreed debts. Map each through its collaboration ID and agreed revision to the recipient’s corresponding debt. Build an explicit recipient payload with only the allowed fields. Keep the disclosed transfer total separate from the amount accepted into the recipient’s ledger. Never turn a private remainder into recipient credit. Validate the entire request again on acceptance. Match possible duplicates only after explicit confirmation.

## Delivery order

Each stage is a separate review point. Keep unfinished actions unavailable until they can save, sync and recover correctly.

| Stage | Work | Evidence before moving on |
|---|---|---|
| 1. Debt corrections | Start with the title case above. Then cover edits, permanent member lock after approval, safe cancellation, retained revisions and rejection. | Two linked accounts, private pre-link debt, offline edit, superseded request, cancellation refused and restored device. |
| 2. Balances and sync | Add compatible Flyway and SQLite migrations, payment records, split validation, per-currency balances, revision storage and sync support. | Existing debts retain their amounts. A fresh install and an upgraded device agree. Retrying, interrupted sync and rebuilding the local copy preserve pending work. |
| 3. Individual payments | Deliver partial and full payments, both directions, editing and deletion through Manage payments. Cover the shared approval path for one debt. | A 500 kr debt paid down by 200 kr shows 300 kr. Editing the payment to 150 kr restores 350 kr. Deletion restores 500 kr. Rejection preserves private work. |
| 4. Member payments | Add all split methods, exact matches, excess credit, reverse debts, grouped proposals, duplicate review and settlement shortcuts. Extend debt corrections to release allocations. | Test the [500 kr settlement example](REPAYMENT_DESIGN.md#one-payment-form), mixed privacy, rounding and concurrent edits. Failure on one allocation must leave the entire change unapplied. |
| 5. Forgiveness and release checks | Add partial and full forgiveness and verify the complete flow on both platforms. | Creditor-only shared initiation, private debtor recording, no false payments, offline recovery and linked acceptance on separate devices. |

## Compatibility risks

- [SQLite debt deletion](../mobile/src/features/debts/data/SqliteDebtRepository.ts) now hides deleted rows. [SyncEngine](../mobile/src/data/sync/SyncEngine.ts) also replaces member and debt rows during bootstrap. A full restore currently reloads active records only. Plan how payment references to deleted debts will resolve before introducing them. Restore parents before dependants and protect unsent edits.
- [SqliteSyncStore](../mobile/src/data/sync/SqliteSyncStore.ts), the outbox schema and [remote entity types](../backend/src/main/java/com/debtulator/backend/sync/SyncEntityType.java) assume members and debts. Extend validation, dependency ordering, acknowledgement, conflict handling, pull and bootstrap together. Follow the [accepted debt sync test](../mobile/src/data/sync/acceptedDebtSync.test.ts) for database-backed recovery cases.
- Deploy compatible remote support first. Test older clients against the new server. Version or negotiate sync support before introducing new payloads. An older client that sees only the face value could report a paid debt as outstanding. Agree on a safe rollout before enabling payments.

## Still open

Agree on what to disclose when an overpayment creates a reverse debt or credit, how to resolve competing revisions, and how older installations display affected balances. Existing credit use, currency conversion, smart debt matching and activity screens remain deferred.
