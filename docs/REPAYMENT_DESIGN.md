# Debt editing and repayment design

Discussion draft · 14 December 2026

See the [proposed implementation plan](REPAYMENT_PLAN.md) for sequencing, technical risks and tests.

This note records product decisions for [debts and recorded payments](USER_STORIES.md#11-recorded-payments-and-repayments). It leaves implementation status, schema design and API contracts open. Recording a payment means money changed hands outside Debtulator.

## What the user controls

Each user can keep an accurate ledger independently, including offline. A private entry takes effect immediately. The other person’s ledger changes only when they accept a shared proposal. Rejection, a delay or unlinking preserves private work and the last agreed facts.

Keep the debt amount, payments, credits, forgiveness and corrections distinguishable. Derive what remains from the current terms and the amounts applied. Track the reason an obligation closed. Deleting a mistaken record never counts as repayment. Record the original facts, allocations, changes, actors, dates and agreement decisions from day one. The history and activity interface comes later.

## One payment form

**Design update.** The [Morning Light debt details shortcut](design/morning-light.md#compact-balance-and-note) starts Record payment with the editable remainder selected. The blank amount below describes the general form. The earlier two-button arrangement in this draft remains exploratory. See [debt cards](design/morning-light.md#debt-cards) for inline entry, agreement and Undo.

Record exactly what changed hands, in the currency and on the date it happened. Settlement shortcuts suggest an editable amount. The user confirms the actual amount paid or received. Changing the split never changes that amount.

| Start from | Initial amount | Initial distribution |
|---|---|---|
| Debt → Record payment | Blank | Apply to this debt first |
| Debt → Settle | Remaining amount | This debt |
| Member → Record payment | Blank | Suggest a split or choose debts |
| Member → Settle up | Net amount in the selected currency | Same distribution options as Record payment |
| Edit payment | Saved amount | Load the saved split. Temporarily exclude this payment’s effects when calculating available amounts |

Show who paid whom, currency, amount, payment date and optional note. Both directions work. A payment can cover multiple debts. A debt can receive multiple payments. Only apply money to debts with the matching member, direction and currency. Show the proposed distribution before confirming. Cancelling leaves the ledger untouched.

**Example.** You owe Sarah 200 kr for dinner, 500 kr for a hotel and 100 kr for tickets. Sarah owes you 300 kr for groceries. Settle up starts at 500 kr. Applying 200 kr to dinner and 300 kr to the hotel leaves 300 kr open in each direction. The net is zero. Only dinner closes. Applying all 500 kr to the hotel instead closes only the hotel. Neither choice clears groceries.

### Distribution

Show the split directly in the payment form and update it as the user enters the amount. Tap the current method to reveal other distribution options. Keep the final review separate so the user can check the resulting balances and what the other person will see before saving.

- **Automatic** pays overdue debts first, then the earliest due dates, then the oldest undated debts. Use age to break ties. Offer an exact match as a shortcut.
- **Prioritise** pays a chosen debt first and suggests where the rest goes.
- **Proportional** splits by outstanding amount across all or selected debts.
- **Custom** lets the user choose individual amounts, including zero.

Keep totals exact at the currency’s precision. Show the amount applied and what remains on each debt. Prevent negative balances. Offer to spread excess from one debt to others. For any remainder, suggest credit, offer a reverse debt or let the user correct a mistaken amount. Confirm the choice. Advance payments can create credit even with no open debts.

Keep existing credit separate from new payments. Do not prompt to apply it when creating a debt or recording a payment. For example, with 200 kr in prior credit and a 500 kr debt, a 300 kr transfer applied to that debt leaves 200 kr outstanding and 200 kr in credit. The member’s net balance can be zero while the debt remains open.

### Manage payments

Open **••• → Manage payments** from a member to see all payments involving that member, including advances. From a debt, show only payments allocated to that debt.

Selecting a payment opens the same form used to record it, prefilled with the complete payment and every allocation. For example, opening a 500 kr payment from Dinner shows both the 200 kr applied to Dinner and the 300 kr applied to Hotel. **Delete payment** at the bottom of the form applies to the whole payment. To change only Dinner’s share, edit the split. Preview all affected debts before confirming.

### Corrections

- Reuse the same form for edits. Show the effect on other debts, credit created by that payment and linked requests. Save the whole correction together. Deleting a payment reverses its effects and can reopen debts.
- Deleting a debt releases its allocations. Reducing the debt below the amount already paid releases only the excess. Offer redistribution, credit or correction of a mistaken payment. Preserve unaffected allocations. Increasing a settled debt can reopen it.
- Titles can change without approval. Changes to agreed amounts and due dates require renewed acceptance. A member can never be replaced after first approval, even after unlinking or disagreement. Before first approval, withdraw any pending request before reassignment. Guide changes to member, currency or direction through correction wherever existing payments are affected. Changes to agreed currency or direction also need renewed acceptance.
- Either party can propose cancellation. Remove the debt privately at once. Rejection leaves the other ledger intact and the shared cancellation disputed. Preserve records of the original obligation.

## Linked members

Linking never publishes earlier private debts. For a mixed payment, disclose the full amount, the shared breakdown and the aggregate outside the request. Never expose private debt titles, counts, individual amounts or notes. Preview the recipient’s view before confirmation. Group agreed allocations into one request. A pending debt’s payment can be proposed separately after acceptance, referencing the original payment.

For example, if 700 kr of a 1,000 kr payment applies to agreed debts, request approval for 700 kr. Mention the remaining 300 kr as outside the request. The recipient’s ledger must only reflect the accepted portion. For unlinked members, skip all sharing steps.

Suggest possible duplicates using participants, direction, currency, amount, date and overlapping shared allocations. Ask whether they represent the same payment. Never merge silently. Resolve differing distributions before counting a matched payment once.

## Proposed screen choices for review

1. Put **Record payment** and **Settle up** under the member’s existing Overview balance. Keep Debts as the route to a specific debt. Show both directions when the net is zero and hide the zero-value settlement shortcut.
2. On debt details, lead with the remaining amount and show the original amount below. Place **Record payment** and **Settle** together. Put edit, payment management and deletion in the overflow menu. Explain locked fields in context.
3. Offer **Edit payment** on the confirmation screen as a shortcut for immediate corrections.
4. Until conversion ships, show separate balances per currency and ask which to settle when necessary. Keep each credit in its original currency. Never use the current 1:1 conversion placeholder to allocate money.

## Review and recovery

Mixed proposals include the total outside the request, including any credit or reverse debt. A completely private transfer generates no new proposal. A change to a reviewed balance requires a fresh comparison. See [conflict recovery](REPAYMENT_PLAN.md#payment-conflict-recovery).

## Deferred

[Future forgiveness idea #42](https://github.com/SimmoM8/debtulator/issues/42) · Partial or full forgiveness reduces the balance separately from money paid. Only the creditor can propose shared forgiveness. The debtor can record forgiveness privately. Acceptance changes the shared balance.

Applying existing credit to debts or converting it into a reverse debt is deferred. This is separate from choosing how to record an excess amount at the time of payment.

Smart matching of opposing debts is a separate, optional feature. No automatic clearing at zero. Currency conversion will preserve original currencies, show approximate synchronised estimates, allow payments in other currencies and manual rates, and store confirmed rates and amounts permanently for both parties. Future rates cannot reopen a settled debt.
