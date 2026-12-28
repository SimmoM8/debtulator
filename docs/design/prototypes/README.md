# Interactive studies

[Resume the design](../README.md) · [Approved guide](../morning-light.md) · [Open screen decisions](../screens.md)

## Play offline

From the checkout run the following with Python 3. Use a fresh destination each time.

```sh
python3 docs/design/prototypes/export.py ~/Desktop/Debtulator-studies
```

Open `index.html` in that folder with a modern browser. Start with **morning-light-apricot-mist**. Use the variation selector and **Adjust** above the study, plus the controls inside it. Reload to reset. Copy the whole folder to share offline. No app, account or server is needed.

The links below point to exact source fragments. Each retains its CSS, inline art, JavaScript and sample data. The exporter only replaces the remote font import in the *copy* with bundled Google Fonts Latin files and adds a local wrapper. Font sources and licences are in [fonts](fonts/). The wrapper supplies variation switching, adjustment controls and the first study’s external plus glyph. Host menus and saved chat state are outside the phone UI. Browser and font rendering can differ. These studies are independent slices. No single one implements the full guide.

## Evidence and interpretation

The last column identifies the **user feedback** in the private archive by December 2026 segment day and line, e.g. `21-3120` maps to `turns/21-3120-user.txt`. The preceding assistant turn describes the comparison. Two boundary prompts recur. The local project INDEX links the archive. Keep observations separate from approvals. Illustrative names, amounts, dates and prototype-only actions carry no product authority.

### Identity and artwork

| Source | Response and consequence | Evidence |
| --- | --- | --- |
| [Home](originals/debtulator-home.html) | People first vs Due dates first opened the hierarchy discussion. Neither became the final Home. Utility ranks first. Keep the receipt boat and allow a shared visual language with native gestures. | 16-0013, 16-0112, 16-0124 |
| [Directions](originals/debtulator-directions.html) | Harbour’s illustrated hero stood out over Paper, Sea Glass and Signal. This was art direction only. | 16-0265, 16-0277 |
| [Harbour studies](originals/harbour-studies.html) | Breakwater, Sea Mist, Afterglow, Blue Hour and Original Harbour. Blue Hour’s ice and cobalt felt especially fresh. Navy and apricot supplied warmth. Pure blue risked feeling cold. Angular layers felt rigid. | 16-0405, 20-0013 |
| [Calm](originals/harbour-calm.html) | Morning Light combined both palettes. Serif headings brought elegance, DM Sans kept figures modern and readable. All sans and serif balances lost that contrast. Retain the resting boat and allow night details. | 20-0116, 20-0336 |
| [Water](originals/morning-light-water.html) | Original water felt calmer than Slow Swell. Mirror Water’s reflections were worth keeping. Ripple Rings and Paper Ribbon remained studies. | 20-0224 |
| [Reflections](originals/morning-light-reflections.html) | Quiet Folds kept the original flowing edges and subtle reflections. Open Water, Long Swell and the Home/Inbox pairing tested where each belonged. Use Mirror Water from the previous study for empty states. | 20-0336 |

### Structure and creation

| Source | Response and consequence | Evidence |
| --- | --- | --- |
| [Navigation](originals/morning-light-navigation.html) | Minimal curated Home alongside the full Debts list and People. Compare Three tabs, Centred with Groups and Plus beside Events. The future shared destination matters. Order and naming remain open. | 20-0459, 20-0611 |
| [Shortcuts](originals/morning-light-quick-actions.html) | Icon row preferred over Two shortcuts and People first. Keep common tasks close without repeating the ledger. | 20-0697 |
| [Grid](originals/morning-light-action-grid.html) | Two rows of three vs four across. Reordering and Edit were experiments. Only shared expenses fit. | 20-0697, 20-0785, 20-0795 |
| [Add](originals/morning-light-add-menu.html) | Fan preferred over floating menu and bottom sheet. Preserve a clear central action across screens. | 20-0933, 20-0945 |
| [Fan motion](originals/morning-light-fan-motion.html) | Borrow Quiet Lift’s timing and button folds, Soft Wake’s waves. Paper Fan’s pleats were left out. | 20-1189 |
| [Quiet Lift × Soft Wake](originals/morning-light-quiet-wake.html) | Approved combined fan. Replay both themes. Paper becomes part of the app’s identity, with restraint on dense surfaces. | 20-1281 |

### List and payment

| Source | Response and consequence | Evidence |
| --- | --- | --- |
| [Debts](originals/morning-light-debts.html) | Newest first over By due date and By direction. A due date is often absent. | 20-1515 |
| [Rows](originals/morning-light-debt-rows.html) | Take scanability from Folded arrows, cards from In plain words and expansion from Item icons. Inferring a subject from free text is too complex for now. Drop folds on direction icons. | 20-1681 |
| [Cards](originals/morning-light-debt-cards.html) | Individual Payment rings cards beat Monthly cards and Open list. Use a straight bar on expansion. Avoid changing collapsed height with status. | 20-1822 |
| [Ring cards](originals/morning-light-ring-cards.html) | Quiet marks chosen over Full labels and Person first. Compact status cues preserve breathing room. | 20-2005 |
| [Motion](originals/morning-light-card-motion.html) | Quick actions with Unfold. History was secondary. Reveal Inline payment on demand. Glide and Stagger remain comparisons. | 20-2244, 21-0007 |
| [Intermediate payment](originals/morning-light-inline-actions.html) · [Unfold payment](originals/morning-light-unfold-payment.html) | The second was presented. The expanding field, live preview and Undo worked well. Timing and colours changed later. No separate approval for the intermediate file. | 21-0264 |
| [Themes](originals/morning-light-payment-themes.html) | Harbour, Tonal and Ice. Tonal paired well with blue. Fighting button colours and the input outline were distracting, particularly at night. | 21-0264, 21-0493 |
| [Tonal](originals/morning-light-tonal-payments.html) | Apricot improved outgoing cards alongside Sand and Sunset. Waiting for someone must never block another local payment. The 30-second delay and ending Undo on View details were explicitly superseded. | 21-0493, 21-0709 |
| [Payment replies](originals/morning-light-payment-replies.html) | Test both perspectives, immediate requests and decision-based Undo. Dot means action needed. The later clarification overrides the example’s “Debt agreed” while a payment is pending. Its details sheet also predates the dedicated screen. | 21-0709, 21-0981 |

### Debt details

| Source | Response and consequence | Evidence |
| --- | --- | --- |
| [Details](originals/morning-light-debt-details.html) | A dedicated screen allows growth beyond Quick sheet. Keep Balance first’s overlap, drop the unnatural expansion. Paper trail’s timeline remains exploratory. | 21-1302 |
| [Headers](originals/morning-light-debt-headers.html) | Low tide balances a side boat and overlapping card better than a bare header or larger scene. Scrolling past the toolbar was the concern. | 21-1483 |
| [Scroll](originals/morning-light-low-tide-scroll.html) | Title and balance over Title only. Retain context once the hero and amount scroll away. This study owns scroll behaviour, not the latest card styling. | 21-1703 |
| [Balance](originals/morning-light-balance-cards.html) | At a glance, Progress ring and Folded receipt. Make remaining money dominant. Avoid giving gradual repayments undue weight. | 21-1879 |
| [States](originals/morning-light-balance-states.html) | Unpaid, Partly paid and Paid in full. Keep progress visible and prefill the editable remainder. | 21-2028 |
| [Lines](originals/morning-light-balance-lines.html) | Folded edge integrates progress into the bottom more quietly than a separate line or side-by-side breakdown. Keep the corner and remove its glow. | 21-2220 |
| [Matte folds](originals/morning-light-matte-folds.html) | Turned corner over Fine crease or Boat fold. Soften it further and check height across states, directions and themes. | 21-2430 |
| [Sizes](originals/morning-light-corner-sizes.html) | Compact over Original after comparing heights. Moving the note to Activity was unresolved here. | 21-2716 |
| [Notes and peach](originals/morning-light-notes-and-peach.html) | Below the card with icon and expandable long text over Inside or Under the title. Isolated peach accents felt disconnected. Apricot sky brought cohesion, Soft clay quieter controls. | 21-2716, 21-2925 |
| [Apricot mist](originals/morning-light-apricot-mist.html) | Approved combination. The warm sky and water tie the subtle controls to the scene. The other direction retains Morning Light blue. Activity is illustrative. | 21-3120 |

## Preservation boundary

December capture includes all 31 linked studies plus the intermediate payment source. The private evidence ZIP also holds the ring-card width check, payment-themes backup, tonal-payments original, pre-checkpoint artwork and guide, turn extracts, and recorded interactions and states. The companion archive contains standalone host exports. Use the repo viewer for offline playback. See the local INDEX for both archives.

Earlier test settings included 77 px rows, 15 px button corners and #2E3857 on the first Home, a 96 px hero with Navy & apricot and Source Serif 4, a 550 ms Soft Wake and 22% corner contrast. These were experiments. Recorded selections sometimes differ from explicit feedback. No separate user annotation image or external design board was identified. In-place intermediate saves without a retained file are unverified. For a missing revision, check the original chat attachment or export, then a dated backup of the visual source folder. Preserve any recovery alongside the existing files.

For subsequent work keep each submitted source under a new descriptive filename, link it with its feedback here, and keep the guide current. Preserve old sources byte for byte. Run the exporter and test the changed interaction before handing over.
