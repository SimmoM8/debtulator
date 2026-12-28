# Debtulator · Morning Light

Debtulator is for money between people. It helps people record debts, share expenses and settle up. Keep the focus on who owes whom, what remains and what happens next.

The paper treatment, palette, typography, water artwork, floating add menu and debt card interactions below are approved for iOS and Android. Debt details also has an approved header, balance card and note placement. The Activity layout remains open.

[Design index](README.md) · [Navigation and screen scope](screens.md) · [Interactive sources, alternatives and feedback](prototypes/README.md)

## Design priorities

The agreed order is **minimalist utility**, **friendly personal finance**, **premium fintech**, then **distinctive and playful**. Use that order to break ties. No numerical weighting was agreed. Expenses are exclusively shared. Keep personal budgeting and general financial dashboards out of scope.

The aim is to make the answer easy to find, even when the relationship or payment history is complicated. Preserve one clear focal point, readable amounts, quiet secondary information and short routes to everyday tasks. Keep internal terms such as “sync” out of customer-facing copy. The two platforms can share custom surfaces while retaining familiar native interactions.

**Reading of the feedback.** Room around important information matters more than filling every gap. Individual cards work when they scan as quickly as a list. A small illustration, fold or transition can carry the identity without repeating it on every icon. Avoid rigid waves, luminous corners, competing button and field colours, or a dramatic transformation on every navigation. The preferred warmth comes from light in the whole scene. Blue Hour’s clean blues and Harbour’s apricot together address the concern that a fully cool palette might feel bleak.

## Folded paper across the app

The [receipt boat](../../mobile/assets/brand/Debtulator-logo.svg) sets the visual language. Carry its fine creases, overlapping edges and soft light into everyday controls. Use the same shapes and hierarchy in both themes. Let native back gestures, sheets, keyboards and accessibility settings follow the platform.

| Surface | Paper treatment |
| --- | --- |
| Screens and forms | Warm paper by day, navy by night. Use space and fine rules to separate content. |
| Actions and selections | Pick one edge to catch the light. Use a short diagonal crease, a fine highlight and a slightly darker underside. Keep icons clear of the fold. |
| Dense lists | Carry the detail on a small leading mark or the selected control. Leave names, dates, amounts and input fields on flat, legible surfaces. |
| Illustrations | Let the boat rest on curved paper edges. Keep the strongest illustration on Home and use reflections for quiet moments. |

Use folds as decoration. A label, icon or change in weight must still convey the action, selection or status when the decoration is hidden. Keep shadows shallow and reserve motion for a response to an action. The [existing brand masters](../../mobile/assets/brand/README.md) remain the boat reference. Morning Light changes the in-app palette. Launcher and splash revisions remain unreviewed.

## Floating add menu

**Quiet Lift × Soft Wake** is the approved combination. The centred apricot + opens the same fan from every tab. Home shortcuts can change independently. Keep the current screen visible through a soft blur and a navy gradient that deepens towards the controls.

| Left to right | Add person | Record payment | Add debt | Split expense | Create group |
| --- | --- | --- | --- | --- | --- |
| Horizontal offset from + | −36% | −24% | 0 | +24% | +36% |
| Rise above + | 10% | 39% | 49% | 39% | 10% |

Offsets use screen width in the phone reference. Keep Add debt at the apex in pale apricot, with ice blue for the other four circles. Split expense is for shared costs only. Group actions belong to the future Groups release. Show only available actions when shipping.

- **Button folds.** The reference uses a 72 pt/dp centre button and 55 pt/dp action circles. A fine 140° crease crosses the lower-right corner about 71% along the gradient. The underside picks up the button colour. Start with 75% fold opacity.
- **Quiet Lift.** Rotate + by 45° to become ×. Lift the centre action first, followed by the inner and outer pairs at roughly 24 ms intervals. Land together at 310 ms, with a small overshoot and a soft settle. Reveal the folds and labels in the second half. Close in 175 ms.
- **Soft Wake.** Raise three low paper waves under the centre button, with a faint ripple that settles just after the icons. Keep the water below the labels. Start at 69% artwork opacity. Use the same motion and geometry in light and dark mode.
- **Interaction.** Tap + then choose an action, or hold and slide to a highlighted action. Release away from a target to cancel. Support outside tap, × and platform back to dismiss. With reduced motion, show the open state immediately. Keep a tap path for every gesture and allow labels to grow.

These dimensions and timings describe the approved preview. Verify reach, text scaling and gesture behaviour on both platforms during implementation.

## Debt cards

Use **Quiet marks** for individual cards, newest first. Keep collapsed cards the same height at a given text size. Show the title, person, remaining amount, agreement mark and direction in words with a small arrow. A ring around the plain direction icon shows payment progress. Keep folds off the icon.

- **Quick actions.** Tap the row to unfold it in place. Keep the header in view, show the paid and remaining amounts with a straight progress bar, and give the agreement in words. Include a due date only when one exists. Place View details and Record payment underneath.
- **Inline payment.** Record payment widens into the amount field. All fills the balance. As the user types, show the extra progress in a lighter tint and preview the remaining balance. Cancel reverses the transition and leaves the card open. Record requires a valid amount and an explicit tap.
- **Record payment.** Update the recorder’s balance, ring, bar and payment history immediately. Send a request to the linked member straight away. Approval updates the other member’s balance. A pending or declined request leaves the recorder’s changes intact. Private payments stay private. Keep Record payment available whenever a balance remains.
- **Undo.** Each payment is independent. While its request is pending or declined, Undo reverses the payment and removes the request from both views. Once approved, remove Undo for that payment. If approval and Undo happen together, check the latest decision before changing either record. Private payments can be undone without contacting anyone.
- **View details.** Opening details has no effect on a request or on Undo. Show the most recent payment on the expanded card. Keep eligible earlier payments undoable in payment history.
- **Agreement.** The tick means “All agreed” across the whole debt. Include the original debt, every edit, update, payment and any other request. Recheck the whole debt after each change, reply or Undo. A single approval cannot clear another outstanding request.
- **Needs your reply.** Keep a small dot beside the person’s name while any incoming request needs a reply. Opening the card or details leaves the dot in place. Clear it once all incoming requests have been answered or withdrawn. Include “Needs your reply” in the accessible label and spell it out on expansion.
- **Other states.** Give incoming requests priority, then unresolved differences (“Not agreed”), then outgoing requests (“Waiting for Maya”). Show “All agreed” only when both people agree on everything. Use a lock and “Private” for a private debt. Keep edits and payments available independently of replies.
- **Plain language.** Use people’s names and everyday verbs throughout the app. “Request sent to Maya”, “Maya approved” and “Maya declined” describe individual changes.
- **Motion.** Use Unfold on expansion and reverse it on collapse. Respect reduced motion and preserve focus and list position.

There is no countdown, deferred send or cut-off on navigation. Treat these rules as the interaction contract across screens, including when a study shows an older state. Keep an unapproved payment request removable even after a decline. Corrections following approval are a separate open flow. See the [linked-pair rule](../USER_STORIES.md#linked-pair-agreement-rule).

Use tonal blue on You’re owed cards and **Apricot mist** on You owe cards. Match the primary action, direction arrow, ring, progress bar, amount field focus and All shortcut. Keep View details and Cancel neutral.

## Debt details

Open View details on a dedicated screen with a simple slide. Keep the platform’s usual back gesture and return to the same expanded card and scroll position.

- **Low tide.** Place the serif debt title on the left, above the person’s name and date added. Float the boat on the right, with the balance card overlapping the water. Keep the artwork compact and let long titles wrap clear of the boat.
- **Title and balance.** Keep Back and Edit in place. As the user scrolls, fade the illustration into the page before it reaches the toolbar. Show the debt title in the centre as the large title leaves. Once the amount scrolls away, add the direction and remaining amount beneath the title, or “Settled” when paid in full. Keep the toolbar height steady.
- **Return to top.** Reverse the changes on the way back. Tapping the compact title returns to the top. Respect reduced motion.

### Compact balance and note

Use the **Compact** card with a matte **Turned corner** at the top right. The reference fold is 21 pt/dp with the progress colour mixed into the card surface at 16%. Keep the corner free of glow. Centre the direction arrow and words above the remaining balance, the largest figure on the screen. Keep the footer free of dividers.

| Payment state | Balance | Footer and bottom edge |
| --- | --- | --- |
| Unpaid | Full amount remaining | Centre the agreement status above an empty track. |
| Partly paid | Amount remaining | Show “150 kr of 600 kr paid” on the left and the agreement status on the right. Fill the edge in proportion to the amount paid. |
| Paid in full | “Paid in full” in Source Serif 4, with “You paid Maya” or “Maya paid you” above | Show total and payment date beside the agreement status. Use a full neutral edge. |

Build the 4 pt/dp progress bar into the bottom edge. Mix the fill colour into the card surface at 18% for the track. Keep payment and agreement independent. A fully paid debt can still show “Waiting for Maya”. Record payment starts with the remaining balance selected and editable, with a live preview before confirmation.

Place the optional note **below the card and above Activity** with a small note icon. Show a short note in full. When it exceeds one line, show a preview with a chevron and let the whole row open a sheet with the full text. Hide the row and its spacing when there is no note.

## Water artwork

![Quiet Folds on the top row and Mirror Water below, with light mode on the left and dark mode on the right](morning-light-water.svg)

| Placement | Treatment | Boat reflection |
| --- | --- | --- |
| Home | **Quiet Folds** · low, curved paper edges around the resting boat | 46% |
| Debt details | **Low tide** · compact waterline with the boat to the right | 46% |
| Empty states | **Mirror Water** · a level horizon and broken reflections beneath the larger boat | 62% |

Keep the [receipt boat](../../mobile/assets/brand/Debtulator-logo.svg) and its folds intact. The apricot sunrise gives way to a crescent moon and a few stars in dark mode. The water highlights dim to 55% of their daytime strength.

## Typography

Use **Source Serif 4** for the Debtulator wordmark and headings. Use **DM Sans** for balances, amounts, dates, labels and body text. Use lining, tabular figures for balances and amounts so the digits line up.

## Reference measurements

These are source values for reproducing the studies, in CSS pixels and milliseconds. They are starting points for native testing. The project has no approved universal spacing scale or full component library yet.

| Reference | Values |
| --- | --- |
| [Quiet marks](prototypes/originals/morning-light-ring-cards.html) | Collapsed height 76, gap 9, direction ring 42 with 2.7 stroke at reference text size. Preserve equal heights as text scales. |
| [Unfold payment](prototypes/originals/morning-light-unfold-payment.html) | Unfold 390 open and 265 close. Inline field 300 in and 210 out. |
| [Apricot mist](prototypes/originals/morning-light-apricot-mist.html) | Reference phone up to 392 wide. Side spacing scales around 5.5% between 14 and 22. Balance overlaps the water by 4.7% of container width. Card radius 19, padding 14 top, 17 sides, 16 bottom with narrower side insets on small screens. |
| Compact typography | Remaining figure 36–42, settled heading 26–30, footer 12 with a 10 gap above it. Use the source for responsive exceptions. |

## Palette

| Role | Light | Dark |
| --- | --- | --- |
| Sky | `#D7E8FC` | `#172949` |
| Horizon | `#FFF0DF` | `#30466B` |
| Horizon glow | `#FFDEBA` | `#895D6938` |
| Water | `#9FBFEB` | `#39598C` |
| Fold | `#719BD9` | `#294879` |
| Deep water | `#3D69B6` | `#18345E` |
| Reflected sky | `#C3D6F1` | `#506DA3` |
| Apricot | `#F8A875` | `#F3A278` |
| Sunlight or moonlight | `#FFF1C9` | `#FFE6BB` |
| Ripple highlight | `#FFFFF7` | `#BCD7FF` |
| Text over sky | `#172E53` | `#F8F5F0` |
| Paper | `#FFFDF9` | `#111B2E` |
| Primary text | `#202C43` | `#F2F4FF` |
| Secondary text | `#5F687B` | `#AFBACD` |
| Date text | `#2D5591` | `#B8D6FF` |
| You owe | `#8B4745` | `#F3B8A7` |
| You’re owed | `#2559AF` | `#A1C5FF` |

The eight-digit dark horizon glow uses RGBA hex. Pair direction colours with explicit labels.

### Apricot mist

Use the warmer sky and reflections on **You owe** debt details. Keep the Low tide composition and the shared page background. The preview blends 72% Apricot sky into Soft clay for the sky and 32% for the controls. The colours below are rounded to sRGB hex. **You’re owed** keeps the original blue Morning Light treatment.

| You owe | Light | Dark |
| --- | --- | --- |
| Sky | `#F1E5E2` | `#202A48` |
| Horizon | `#FFE8CB` | `#745065` |
| Reflected sky | `#F9D2BD` | `#A2727F` |
| Water | `#A6BBE2` | `#435482` |
| Fold | `#7D99CC` | `#334578` |
| Deep water | `#4968A8` | `#233759` |
| Apricot | `#F29A70` | `#FFB488` |
| Sunlight or moonlight | `#FFF2CD` | `#FFD9B5` |
| Balance card | `#FFFDFB` | `#202A40` |
| Progress fill | `#C26F62` | `#E3A293` |
| Primary action | `#F7E3DD` | `#463845` |
| Primary action text | `#743C3A` | `#FFDBD1` |
