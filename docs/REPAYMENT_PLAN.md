# Debt editing and repayment implementation plan

Stages 2–4 · 14 December 2026 · based on `588b788e`

The [product decisions](REPAYMENT_DESIGN.md) describe what the user sees. Stage 1 merged in PR #41. Stage 2 adds private storage, calculations and sync. Stage 3 adds individual payments. Stage 4 uses the same form for member payments and corrections across multiple debts.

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

## How one payment works

You owe Sarah 500 kr for a hotel. You send 200 kr. The debt keeps its original 500 kr amount. One payment records the 200 kr transfer and one allocation applies 200 kr to the hotel. The remaining balance is 300 kr. Correct the transfer to 150 kr and the balance becomes 350 kr. Delete the payment and the balance returns to 500 kr.

| Step | Where it happens | What to look for |
|---|---|---|
| Calculate | [paymentLedger.ts](../mobile/src/features/payments/model/paymentLedger.ts) | Start with the debt amount and subtract active allocations. When editing, leave that payment out before testing the replacement split. A positive net means the member owes you. Keep each currency separate. |
| Review and save | [paymentMutations.ts](../mobile/src/features/payments/data/paymentMutations.ts) | Recheck the reviewed balances and payment version in SQLite. Save the payment, all allocations, a revision and a single queued change together. |
| Retry | [SyncEngine.ts](../mobile/src/data/sync/SyncEngine.ts) | A retry reuses its mutation ID. A correction has a new mutation ID and the same payment ID. The first version is zero. Offline edits advance in order, and acknowledgements never rewind later edits. |
| Confirm | [PaymentSyncHandler.java](../backend/src/main/java/com/debtulator/backend/payments/PaymentSyncHandler.java) | Lock the affected records, compare available amounts and validate the entire split before writing. A changed balance requires review even if the transfer still fits. Only the owner receives the sync event. |
| Restore | [SqlitePaymentRepository.ts](../mobile/src/features/payments/data/SqlitePaymentRepository.ts) | Restore members, then debts, then active payments with their splits. Local snapshots survive a rebuild. A new device receives current records. Earlier versions remain on the server. |

The payment total must equal the allocated amounts plus explicitly recorded credit or a reverse debt. A 200 kr advance and a later 300 kr payment against a 500 kr debt leave 200 kr of credit **and** 200 kr outstanding. The net is zero. No credit was spent.

See the [SQLite and sync tests](../mobile/src/data/sync/paymentSync.test.ts) and [PostgreSQL tests](../backend/src/test/java/com/debtulator/backend/sync/PaymentSyncIntegrationTest.java) for executable examples.

## Ledger structure

| Record | Responsibility |
|---|---|
| Debt | Keep its identity, terms, owner, member, original currency and agreement references. Retain prior terms when corrected. |
| Payment | Record one actual transfer with owner, member, direction, amount, currency, payment date, optional private note and version. |
| Allocation | Link a payment to a debt with the exact amount applied. Many debts can share a payment and vice versa. |
| Overpayment | Leave the remainder on the payment as credit or link it to a reverse debt. Count it once. |
| Revisions and requests | Retain previous values and splits, actor, time, correction reason where supplied and approval outcomes. Keep private records separate from the shared proposal. |

Derive outstanding amounts from current terms less active allocations. Exclude cancelled debts from active balances. A payment must equal its allocations plus any remaining credit and any amount accounted for by a reverse debt. Preserve the full payment amount when splitting it. Never consume existing credit in a new payment. Calculate net balances per currency, including credit once. A zero net balance does not close individual debts.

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

[Debt forgiveness](https://github.com/SimmoM8/debtulator/issues/42) is a future feature outside these stages.

## How to try an individual payment

Start the backend normally with migrations through [Flyway V18](../backend/src/main/resources/db/migration/V18__payment_distribution.sql). Payment recording is available as soon as the member and currency are available locally, even offline.

1. Open a 500 kr debt. **Record payment** starts empty and **Settle** fills in the outstanding amount. Both open [PaymentScreen](../mobile/src/features/payments/screens/PaymentScreen.tsx) with the keypad focused. Enter the amount that actually changed hands. The direction comes from who owes whom. The form prioritises this debt and shows where any excess goes in the same currency.
2. Enter 200 kr. **Review** shows 300 kr remaining, the payment date and who will be asked to confirm. [paymentEditor](../mobile/src/features/payments/model/paymentEditor.ts) proposes the split and validates it through the ledger. Confirmation rechecks the reviewed debt and saves locally.
3. Open **Manage payments** in the debt menu. Change 200 kr to 150 kr and check for 350 kr outstanding. A fully paid debt also offers **Manage payments** directly. Removing a payment reopens the debt if necessary. The previous versions remain recorded.
4. For a linked, agreed debt, [PaymentAgreements](../backend/src/main/java/com/debtulator/backend/payments/PaymentAgreements.java) checks the collaboration and agreed revision. It sends only the agreed title, currency, direction, amount and payment date. A private or pending debt stays private. A stale share also stays private.
5. The other person can accept or decline in their inbox. Acceptance checks the other person's balance, saves a separate copy in the opposite direction and remembers both versions. A correction cannot overwrite an independent change. Rejection leaves both ledgers alone. Deleting a pending payment withdraws the request. Deleting an agreed payment proposes removal using its last agreed amount.

## Member payments and corrections

Start from **Member → Overview**. Each currency has its own net balance. **Record payment** accepts either direction. **Settle up** suggests the net transfer and disappears at zero. With Dinner 200 kr, Hotel 500 kr, Tickets 100 kr and Groceries 300 kr in the opposite direction, paying 500 kr to Dinner and Hotel leaves 300 kr open each way.

| Responsibility | Where to look |
|---|---|
| Read one consistent snapshot | [usePaymentData](../mobile/src/features/payments/hooks/usePaymentData.ts) refreshes member balances and payment lists. It keeps an open form stable until the user confirms. |
| Edit the transfer | [usePaymentEditor](../mobile/src/features/payments/hooks/usePaymentEditor.ts) keeps temporary inputs. Editing from any debt restores the entire split. The amount is the actual transfer. |
| Distribute | [distribution](../mobile/src/features/payments/model/distribution.ts) filters by member, currency and direction. Tap the method to change it. Proportional shares use integer minor units with largest remainders and a debt ID tie-break. |
| Review and save | [PaymentReview](../mobile/src/features/payments/components/PaymentReview.tsx) shows the affected balances and disclosure. [usePaymentMutation](../mobile/src/features/payments/hooks/usePaymentMutation.ts) prevents repeated saves. SQLite rechecks the reviewed snapshot before writing. |
| Share one request | The server checks every collaboration and revision. For 700 kr shared out of 1,000 kr it publishes 700 kr of lines and the 300 kr outside total. The recipient records only 700 kr. An explicit duplicate match must have the same date, direction, currency and split. |
| Correct a debt | [debtCorrection](../mobile/src/features/payments/operations/debtCorrection.ts) releases only the required shares, newest payments first. [DebtCorrectionHandler](../backend/src/main/java/com/debtulator/backend/sync/DebtCorrectionHandler.java) processes the resulting payment changes and debt edit or deletion in a single transaction. A stale change rolls everything back. |

**Overpayments.** Unallocated money defaults to private credit. The user can instead create a private debt in the opposite direction. It belongs to the originating payment. Changing or removing it requires reviewing any subsequent payments first. A mixed request discloses only the aggregate outside amount, including credit or reverse debt. A completely private transfer generates no new request.

## Payment conflict recovery

When the same 200 kr payment still fits after another device reduces a balance from 500 kr to 300 kr, the user can review the new 100 kr remainder. [PaymentConflictReview](../mobile/src/data/sync/PaymentConflictReview.tsx) shows the comparison. [paymentConflict](../mobile/src/data/sync/paymentConflict.ts) rechecks both copies before sending the same split under a new retry ID. It never silently redistributes money or adds sharing.

If the transfer itself changed, the debt disappeared or the split no longer fits, **Set aside** preserves the unsent changes and their revisions locally in SQLite v11. [paymentRecoveryQueue](../mobile/src/data/sync/paymentRecoveryQueue.ts) follows linked edits and debt corrections as a unit. Independent queued changes still sync first. A successful restore replaces the active ledger and leaves a private summary in Sync status. Check it before manually re-entering any missing transfer in the normal form. Dismissing the summary retains the archive on this device. Removing app data would erase unsent local records.

[Recovery tests](../mobile/src/data/sync/paymentConflict.test.ts) exercise stale reviews, rollback and offline chains. The [two-account test](../backend/src/test/java/com/debtulator/backend/collaboration/TwoPersonCollaborationJourneyIntegrationTest.java) uses MockMvc and PostgreSQL to link two accounts, accept a debt, match two copies of one payment, then reject a correction without changing either private decision.

## Rollout boundaries

- [Flyway V16](../backend/src/main/resources/db/migration/V16__private_payments.sql) adds owner-scoped tables. [SQLite v8](../mobile/src/data/sqlite/migrateDatabase.ts) also widens the queue to accept payments, preserving existing order, retries and conflicts. Older builds capped at v7 cannot open an upgraded database.
- Payment-aware clients send `payments=true` on sync calls. Legacy clients keep the existing bootstrap list for accounts without payments. Once an account has payment history, the server requires a compatible client. An offline legacy install can still display stale amounts.
- [SQLite v12](../mobile/src/data/sqlite/migrateDatabase.ts) removes the old per-account setting while retaining the sync cursor and pending changes. The server still returns `paymentsEnabled: true` so previous builds keep their payment controls. Current builds ignore that field.
- A conflicting payment blocks incoming sync until reviewed. The list, member summary and debt details use the outstanding amount. The debt editor keeps the original amount.
- Correcting an amount within the remaining capacity preserves allocations. When money must be released, review redistribution or keep the remainder as credit. An existing reverse debt takes any further remainder on that payment. The approved member lock still applies.

## Still open

Verify upgrades on older installations and the full linked flow on iOS and Android. A proposed correction cannot automatically replace an independent private remainder on the recipient’s copy. Existing credit use, currency conversion, smart debt matching and activity screens remain deferred.
