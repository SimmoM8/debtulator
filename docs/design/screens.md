# Screen map and open work

[Resume](README.md) · [Component and behaviour guide](morning-light.md) · [Studies and decision evidence](prototypes/README.md)

**Agreed** means selected in discussion. **Preferred** signals a direction with details still to resolve. **Proposed** marks an example or recommendation. Stories describe product needs independently of visual approval.

## Navigation and Home

| Area | Agreed or preferred | Still open |
| --- | --- | --- |
| Structure | Agreed direction A. Home answers “Where do I stand?”, Debts holds the complete ledger and People focuses on each relationship. A raised, oversized central + works across tabs. | Exact tab order and placement with three destinations. Home vs Overview, People vs Members, Groups vs Events. Header access to Inbox and Account is proposed. |
| Home | Agreed Quiet Folds and minimal overview. Preferred compact icon shortcuts just below the hero. Keep what I owe and what others owe me easy to distinguish. | Proposed sections include attention only when needed, upcoming due dates and recent activity. Section order, totals, balance drill-downs, empty and first-use states need review. Check OVERVIEW-001 to 003, especially separate currencies. |
| Quick actions | Preferred icon row, potentially two rows of three. Requested actions are add debt, record payment, add person and add a shared expense. Home choices are independent of the global fan. | The last two slots, customisation, ordering and editing are proposals. Add expense vs Split expense remains a wording choice. |
| Debts | Agreed newest first and [Quiet marks](morning-light.md#debt-cards). Most debts are expected to be casual and undated. Keep a due date contextual. | Search, filters, date grouping, totals, late and settled treatment, ordering after edits and expansion of multiple cards. |
| People | Relationship balance and history across several debts distinguish this destination from Debts. | List and detail composition, member creation, linking, invitations and managing private vs shared information. |
| Groups or Events | Future separate destination for members, relevant debts and shared expenses with sharing and distribution. | Timing, name, allocation and invitation flows. No general expense tracker. No inactive launch tab or action has been approved. |

The initial sketch put + after People, with a future shared tab to its right. The centred study placed + between Debts and People with Groups at the end. The central emphasis and the purpose of each tab are firmer than the exact arrangement. The Home, People, Activity alternative would fold the ledger into Home and lose the distinct task that made A preferable.

## Debt details and related flows

The [screen through the note](morning-light.md#debt-details) is agreed. Full repayment is an expectation to validate, so the editable remaining balance gets priority. The edge still explains partial progress. The note describes the debt itself and stays easy to find even when the history is long.

- **Activity is next for discussion.** Decide what belongs inline or behind disclosure, how to explain creation, edits, payment changes and settlement, and where outstanding replies and eligible earlier Undo actions live. Check empty, single and long histories. Neither a filter nor a separate history view is agreed.
- **Behaviour to preserve.** A payment records money already exchanged. A reply affects the other person’s copy. Settlement and agreement can differ. The withdrawal of an unapproved payment request removes it from both people’s views. How that interacts with internal audit history, concurrent changes and offline delivery still needs engineering review.
- **Other open flows.** Detail editing, overflow actions, corrections after approval, deletion and cancellation, general and multi-debt payments, and composing or editing notes. The older [repayment draft](../REPAYMENT_DESIGN.md) covers allocation and broader forms. Its separate Settle button and overflow layout are proposals for this redesign.
- **Later app coverage.** Creation forms, shared splitting, Inbox and request review, notifications, settings, sign-in and onboarding, and loading, error, offline and accessibility states still need design work. Mirror Water sets the empty-state artwork only. No final platform-specific components or implementation schedule have been selected.

Before changing behaviour consult [user stories](../USER_STORIES.md) §4.4, §7–8, DEBT-008/009, PAYMENT-RECORD-001/003/004/005 and REQUEST-001–006. Earlier screenshots in [the iOS archive](../ios-native-screenshots/) show the existing product.
