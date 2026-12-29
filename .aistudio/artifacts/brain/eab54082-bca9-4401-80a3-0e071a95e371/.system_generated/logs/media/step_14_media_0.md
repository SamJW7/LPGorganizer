# Multi-Planta Manager & Reports Fixes

This plan fixes the three reported issues in Reports & the line graph, adds a customizable Multi-Planta supplier manager with Planta-scoped refill logging and automatic `Puhunan` updates, and preserves all previously approved upgrades intact.

## User Review & Critical Decisions

> [!IMPORTANT]
> All three clarifying questions have been confirmed and govern this implementation:

- **Confirmed Decision 1 — Actual Net Profit Formula**: Deduct **Planta Refill** expenses directly from **Gross Profit** alongside operating expenses (`Actual Net Profit = Gross Profit − Total Expenses`, where `Total Expenses` includes both Operating Expenses and Planta Refill purchases). Each Planta Refill is also plotted in the line graph's daily/hourly expense buckets so the chart and KPI cards stay synchronized.
- **Confirmed Decision 2 — Dynamic Today Line Graph Range**: Remove the fixed `6 AM – 10 PM` window. Today's graph spans **hourly buckets from the first transaction hour to the very last transaction hour** of the day (showing a clean empty state if there are zero transactions today, and a centered single-point view if all transactions occurred in one hour).
- **Confirmed Decision 3 — Legacy Planta Refills Filter**: Older `Planta Refill` records created before Multi-Planta (with no `plantaId`) appear under **`All Plantas`** and a dedicated **`Legacy Refills`** filter option inside **History → Store Expenses**.

> [!NOTE]
> The summary lines `"Cash Collected (incl. Utang Paid): ..."` and `"Planta Refill Purchases (Cash Outflow): ..."` will be completely removed from Reports as requested, keeping only **`Total Unpaid Utang`** cleanly displayed (alongside the KPI cards and chart).

---

## 1. Overview & Core Concept

- **What It Does**: Lets the store owner manage any number of LPG refilling suppliers (**Plantas**), map specific cylinder brands with supplier-specific `₱/kg` angkat rates, log refills strictly per selected Planta with live cost calculation and automatic brand `Puhunan` updates, filter refill expenses by Planta in History, and view accurate Reports Net Profit and dynamic hourly/daily line trends.
- **Target Audience**: Store owner/cashier tracking daily LPG cylinder sales, utang, and multi-supplier refilling costs offline on web or Android APK.
- **Key Value**: Eliminates mismatched refill costs across suppliers, automatically keeps `Puhunan` current after every refill pickup, and ensures Reports Net Profit and the Today trend chart reflect real store activity.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Settings → Plantas (Refilling Suppliers)**
   - Starts completely empty (`[]`) — no starter Planta is auto-created.
   - Owner can **Add**, **Rename**, or **Delete** any Planta.
   - Inside each Planta editor, the owner checks which existing cylinder brands that Planta supplies (the same brand may belong to multiple Plantas independently) and enters that Planta's specific **`Angkat Price per Kg (₱/kg)`** for each assigned brand.
   - Deleting a Planta preserves historical refill expense records using their saved `plantaName` snapshot.

2. **Log Refilled Tanks (Multi-Planta Flow)**
   - **Empty State**: If no Plantas exist yet, opens a clean prompt with a direct **`+ Add Your First Planta`** button that jumps straight into the Planta creator (and returns cleanly once saved).
   - **Planta Selector**: When Plantas exist, displays a **Select Planta** dropdown/pill selector at the top of the modal.
   - **Filtered Brand Rows**: Selecting a Planta dynamically renders **only** the brands assigned to that Planta, pre-filling each row's editable `₱/kg` rate from that Planta's saved config.
   - **Live Cost Breakdown**: Each row computes `(SizeKg × PricePerKg) × RefillQty` with a live per-brand subtotal and a prominent **Grand Total to Pay at Planta (₱)**.
   - **Auto-Update Brand Puhunan**: Confirming a refill batch **always** updates each refilled brand's active `angkatPerKg` / `unitCost (Puhunan = SizeKg × PricePerKg)` so future sales immediately use the latest planta cost for Profit & Loss.
   - **Optional Planta Default Sync**: Unchecked checkbox labeled `"Also save edited ₱/kg as this Planta's new default rate"` persists edited rates back into that Planta's saved brand list when checked.
   - **Auto-Logged Expense**: Saves tank stock (`-Empty`, `+Full`), records the linked `REFILL` entry, and auto-files a **`Planta Refill`** entry into **History → Store Expenses** tagged with `plantaId`, `plantaName` (displayed as `Planta Refill — [Planta Name]`), and the `(kg × ₱/kg) × qty` breakdown.
   - **Voiding**: Voiding either the `Planta Refill` expense or linked refill record cleanly reverses tank counts (`-Full`, `+Empty`) and marks both voided.

3. **History → Store Expenses (Planta Filter)**
   - Adds a **Planta Filter** dropdown alongside the existing Date, Category, and Search controls with options:
     - `All Plantas`
     - Each saved Planta name (plus any deleted Planta names that still have historical records)
     - `Legacy Refills` (for pre-Multi-Planta refill records with no `plantaId`)
   - Expense cards display the Planta name tag cleanly on refill rows (e.g., `Planta Refill — Planta A`).

4. **Reports & Dynamic Line Graph Fixes**
   - **Actual Net Profit KPI**: Reflects `Gross Profit − Total Expenses` (now subtracting both Operating Expenses **and** Planta Refill expenses directly). Expenses KPI label updates cleanly from `Operating Expenses (Excl. Planta Refill)` to **`Total Expenses`** (`Operating + Planta Refill`).
   - **Removed Summary Clutter**: Completely removes `"Cash Collected (incl. Utang Paid): ..."` and `"Planta Refill Purchases (Cash Outflow): ..."` from the Reports summary card.
   - **Dynamic Today Line Graph**: Computes the exact earliest and latest transaction hour from today's active records (sales, expenses, refills, utang payments). Renders continuous hourly buckets from `firstHour` through `lastHour` (no fixed `6 AM – 10 PM` padding).
   - **Specific Week / Month / Custom Pickers**: Keeps `Weekly` (`<input type="week">` with fallback normalization for Android WebViews if needed and `‹ / ›` arrows), `Monthly` (`<input type="month">` + `‹ / ›`), and `Custom` (`From Date` / `To Date`), all synced to the interactive SVG line graph and hover/tap tooltip.

5. **Preserved Approved Upgrades**
   - `"Same-Brand"` label everywhere (no `"Same-Brand Empty Swap"`).
   - Customer History popup without `Utang Paid` and `Total Amount` summary stats.
   - 3rd pricing tier **`Special Price`** (empty by default until configured; strictly blocks `₱0` checkout with a toast warning if unset).
   - Per-card inline auto-saving **Note** input + offline-safe compressed **Attachments** (`800px` JPEG / `1.5 MB` cap with lightbox preview & share/download) inside Customer History.
   - Live top-right header pill synced immediately on `UTANG_PAYMENT` and `VOID` actions, plus 12:00 AM local midnight rollover (`visibilitychange`, Capacitor `appStateChange`, 30s interval).
   - All existing Capacitor APK hooks (safe areas, locked viewport, `user-select`, hardware `backButton`, `saveOrShareNativeFile`), mobile 2-column POS grid + slide-up checkout sheet, and relative `./styles.css` / `./app.js` paths remain untouched.

### Visual Identity & Styling
- Follows the existing clean high-contrast utilitarian light theme (`--primary`, `--border`, amber sales curve `#d97706`, green profit curve `#059669`, red expense text, crisp card borders, zero `backdrop-filter`).
- New Planta manager cards, brand assignment checkboxes, Planta selector, and History Planta filter reuse existing `.card`, `.price-row`, `.field`, `.select`, `.btn`, and `.refill-*` classes with minimal responsive CSS additions.

### Interactive Feedback & Edge Cases
- Empty Plantas state in Log Refilled Tanks offers one-tap jump to create the first Planta.
- Submitting a Planta with an empty name or zero assigned brands shows a clear validation toast.
- Deleting a Planta shows a confirmation modal clarifying that past History records keep their saved Planta name tag.
- Selecting `Special Price` at POS checkout when any cart item has an unset (`null` / `0`) Special Price blocks checkout with a clear error toast directing the owner to set it in Settings.
- Zero transactions today renders a clean empty state inside the line chart card instead of a flat `6 AM – 10 PM` zero line.

---

## 3. Key Product Decisions & Trade-Offs

- **Direct Deduction of Planta Refill in Net Profit**
  - *Chosen Approach*: `Total Expenses` includes both Operating Expenses and Planta Refill expenses, and `Actual Net Profit = Gross Profit − Total Expenses` (both in KPI cards and inside the chart's hourly/daily points).
  - *Why*: Matches the owner's explicit confirmed rule so every peso filed under Expenses & Ops visibly reduces Actual Net Profit in Reports.
- **Auto-Updating Brand `Puhunan` on Every Confirmed Refill**
  - *Chosen Approach*: Confirming a refill always updates `tank.angkatPerKg` (and thus `Puhunan = sizeKg × angkatPerKg`) for every refilled brand, independently of the optional checkbox that updates the Planta's saved default rate.
  - *Why*: Ensures future POS sales immediately reflect the actual latest refill purchase price even if a supplier rate spiked temporarily.
- **Dynamic Hourly Window for Today's Chart**
  - *Chosen Approach*: Compute `minHour` and `maxHour` across today's active records and build hourly buckets only across that span.
  - *Why*: Eliminates wasted empty morning/night space and starts/ends strictly at actual store activity.
- **Local Snapshot Tagging for Refill Expenses**
  - *Chosen Approach*: Store both `plantaId` and `plantaName` on `REFILL` and linked `EXPENSE` records, while keeping `Legacy Refills` selectable in History.
  - *Why*: Renaming or deleting a Planta never breaks historical expense logs or filters.

---

## 4. Technical Architecture & Data Strategy

```text
┌──────────────────────────────────────────────────────────┐
│                 localStorage (state)                     │
│  tanks[]  records[]  utangs[]  loans[]  customers[]      │
│  plantas[] ◄── { id, name, brands:[{tankId,pricePerKg}] }│
└───────┬─────────────────┬──────────────────┬─────────────┘
        │                 │                  │
        ▼                 ▼                  ▼
┌───────────────┐ ┌────────────────┐ ┌─────────────────────┐
│   Settings    │ │  Log Refills   │ │  History & Reports  │
│ Planta CRUD + │ │ Planta Picker  │ │ • Planta Filter     │
│ Brand Assign  │ │ Brand Filter   │ │   (+ Legacy Refills)│
│ & ₱/kg Rates  │ │ Auto-Puhunan   │ │ • Net Profit incl.  │
│               │ │ Auto-Expense   │ │   Planta Refill     │
│               │ │ Void Reversal  │ │ • Dynamic Today Hr  │
└───────────────┘ └────────────────┘ └─────────────────────┘
```

### Data Model Additions & Changes
- `state.plantas` (migrated safely to `[]` if missing on existing backups):
  - `{ id: string, name: string, brands: [{ tankId: string, pricePerKg: number }] }`
- `REFILL` and linked `EXPENSE` records gain:
  - `plantaId: string | null`
  - `plantaName: string` (snapshot at refill time)
- `ui.history` gains:
  - `opsPlanta: 'ALL'` (accepts `'ALL'`, `'LEGACY'`, or a `plantaId` / snapshot key)

### Interactive Component & State Mapping
- **Settings → Plantas Manager**: Renders list of saved Plantas with assigned brand count and rate summary; opens Create/Edit Planta modal (name input + checklist of all `state.tanks` with per-brand `₱/kg` inputs) and Delete confirmation modal. Saves to `localStorage` and re-renders.
- **Log Refilled Tanks**: Detects `state.plantas.length === 0` to render empty-state CTA (`+ Add Your First Planta` calling the Planta creator modal with callback back to Log Refilled Tanks). When populated, binds Planta `<select>` to re-render only assigned brands, recalculates `(sizeKg × pricePerKg) × qty` live, updates tank `fullQty`/`emptyQty` and `angkatPerKg` on save, optionally updates the Planta's saved default rates if checked, writes linked `REFILL` + `EXPENSE` records, and triggers `updateHeaderSalesPill()` + `renderApp()`.
- **History → Store Expenses Filter**: Populates `<select id="hist-ops-planta">` from `All Plantas`, `state.plantas`, any deleted historical `plantaId`/`plantaName` pairs, and `Legacy Refills` (shown when legacy refills exist or always available cleanly). Filters `buildHistoryOpsListHtml()` alongside date, category, voided toggle, and search text.
- **Reports & Line Graph**: `computeProfit()` folds `plantaRefillTotal` directly into `totalExpenses` and `bkt.expenses`, setting `netProfit = grossProfit - totalExpenses`. For `mode === 'today'`, performs a quick pre-pass over today's active records to determine `firstHour` and `lastHour` before seeding hourly buckets. Removes the two requested cash/planta lines from `renderProfitTab()`. Updates `Weekly` filter to support `<input type="week">` cleanly (with `‹ / ›` arrows and value conversion helpers so it works consistently on desktop and Android WebView).
- **Special Price Guardrail**: Double-checks checkout/add-to-cart handlers so selecting or submitting `SPECIAL` when any tank's `specialPrice` is unset (`null` or `<= 0`) blocks the checkout cleanly with a toast prompt.
