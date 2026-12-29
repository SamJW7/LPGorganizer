# Daily Ledger Cash on Hand & Double-Count-Free Net Profit

Add a prominent **Total Amount on Hand** cash-flow metric exclusively inside the **Daily Ledger Financial Summary Card**, and fix the **Actual Net Profit** formula across the Daily Ledger, Reports, trend chart, What-If Calculator, and Print Summary so **Planta Refills** are never double-counted against tank **Puhunan**, while General Store Expenses and **Tax Payments** remain properly deducted.

## User Review & Critical Decisions

> [!IMPORTANT]
> All three Phase 1 clarifications are confirmed and locked into this plan.

- **Confirmed Decision 1 — Reports Expenses KPI Card**: Display **Store Expenses & Tax** only (excluding Planta Refills) so `Gross Profit − Store Expenses & Tax = Actual Net Profit` adds up cleanly right on the screen.
- **Confirmed Decision 2 — Reports Trend Chart & What-If Calculator**: Align both the trend chart's **Net Profit** line and the 30-day **What-If Calculator** to the corrected formula (`Gross Gas Profit − Store Expenses − Tax Payments`, excluding Planta Refills).
- **Confirmed Decision 3 — Print Summary Sheet**: Exclude Planta Refills from **Actual Net Profit** on the Print Summary sheet and display **Planta Refill Outlay (Inventory Restock)** separately as an informational line.

---

## 1. Overview & Core Concept

- **What It Does**: Separates **cash-in-drawer tracking** (`Total Amount on Hand` in the Daily Ledger) from **true profitability** (`Actual Net Profit` across Daily Ledger, Reports, charts, simulations, and printouts) by cleanly categorizing every expense record into three non-overlapping buckets: **Planta Refills**, **General Store Expenses**, and **Tax Payments**.
- **Target Audience / Persona**: LPG store owner reconciling daily cash/digital collections against physical plant refill spending while monitoring genuine profit margins over days, weeks, and months.
- **Key Value**: Eliminates the confusing double-deduction where buying replacement stock from the plant appeared to wipe out profit on top of per-tank `Puhunan`, while still showing real cash left on hand after paying the plant.

---

## 2. User Experience & Visual Design

- **Daily Ledger Financial Summary Card** (only place showing `Total Amount on Hand`):
  - **Cash Position Group**:
    - **Total Bayad (Collected):** `₱X,XXX.XX`
    - **Operational Expenses (Excl. Tax):** `− ₱X,XXX.XX` *(Planta Refills + General Store Expenses on the selected date)*
    - **Total Amount on Hand:** **`₱X,XXX.XX`** *(highlighted metric box — green/blue tone when zero or positive, warm red when negative)*
    - **Total Utang (Remaining):** `₱X,XXX.XX`
  - **Profitability Group**:
    - **Gross Gas Profit:** `₱X,XXX.XX`
    - **Minus Store Expenses & Tax:** `− ₱X,XXX.XX` *(General Store Expenses + Tax Payments on the selected date, excluding Planta Refills)*
    - **Actual Net Profit:** **`₱X,XXX.XX`** *(highlighted bottom metric box — green when ≥ 0, red when negative)*
- **Reports Tab** (no `Total Amount on Hand` shown here):
  - KPI card labeled **Store Expenses & Tax** shows `generalStoreExpenses + taxPaymentsTotal` with subtitle `Excl. Planta Refills`.
  - **Actual Net Profit** KPI card reads `Gross − Store Exp. & Tax`.
  - Trend chart **Net Profit** line and **What-If Profit Calculator** both deduct only `generalStoreExpenses + taxPaymentsTotal`.
- **Print Summary Sheet**:
  - `Less: Store Expenses & Taxes` shows `generalStoreExpenses + taxPaymentsTotal`.
  - `Actual Net Profit` reflects `grossProfit − (generalStoreExpenses + taxPaymentsTotal)`.
  - Adds a separate informational line: `Planta Refill Outlay (Not deducted from Profit)`.
- **Visual Identity & Theme**:
  - Matches the existing crisp, flat, utilitarian card styling (zero `backdrop-filter`).
  - Clear visual separation between the **Cash on Hand** section and the **Profitability** section inside the Daily Ledger summary card using subtle horizontal divider spacing and distinct highlighted total boxes (`tabular-nums` right-aligned peso values).

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Mutually Exclusive Expense Buckets**
  - *Chosen Approach*: Classify every active `EXPENSE` record into exactly one bucket:
    1. **Planta Refill** (`isPlantaRefillExpense`)
    2. **Tax Payment** (`isTaxPaymentRecord`)
    3. **General Store Expense** (all remaining operational expenses such as Rent, Electricity, Permits, Delivery Fuel, Repairs, Supplies, Other)
  - *Why*: Guarantees zero double-counting between `Tax Payments`, `Planta Refills`, and `General Store Expenses` in both formulas.
- **Decision 2 — Scope `Total Amount on Hand` Strictly to Daily Ledger**
  - *Chosen Approach*: Render `Total Amount on Hand` only inside the Daily Ledger Financial Summary Card, never inside Reports KPIs or Print Summary.
  - *Why*: Directly follows the store owner's daily reconciliation workflow and keeps the Reports tab focused cleanly on revenue, margin, and net profit.
- **Decision 3 — Preserve `totalExpenses` Field Meaning vs. Dedicated Fields**
  - *Chosen Approach*: Expose explicit computed fields on both the Daily Ledger summary object and the Reports aggregation object (`generalStoreExpenses`, `taxPaymentsTotal`, `plantaRefillTotal`, `operationalExpensesExclTax`, `profitExpensesTotal`, `totalAmountOnHand`, `netProfit`), while keeping raw `totalExpenses` intact for any category breakdown display.
  - *Why*: Eliminates ambiguous arithmetic and makes every formula self-documenting and consistent.

---

## 4. Technical Architecture & Data Strategy

```text
┌────────────────────────────────────────────────────────────────┐
│                Active Records for Date / Period                │
│  • SALE / UTANG_PAYMENT  → Bayad (collected), Gross Gas Profit │
│  • EXPENSE classified into 3 mutually exclusive buckets:       │
│      [A] Planta Refills       (inventory restock)              │
│      [B] General Store Exp.   (Rent, Fuel, Permits, etc.)      │
│      [C] Tax Payments         (BIR, Permits tax, etc.)         │
└───────────────┬────────────────────────────────┬───────────────┘
                │                                │
                ▼                                ▼
┌──────────────────────────────┐  ┌──────────────────────────────┐
│     Daily Cash Formula       │  │      Net Profit Formula      │
│     (Daily Ledger ONLY)      │  │ (Ledger, Reports, Chart,     │
│                              │  │  What-If & Print Summary)    │
│  Total Bayad                 │  │                              │
│  − ([A] Refills + [B] Store) │  │  Gross Gas Profit            │
│  ──────────────────────────  │  │  − ([B] Store + [C] Tax)     │
│  = Total Amount on Hand      │  │  ──────────────────────────  │
│    (Excludes [C] Tax)        │  │  = Actual Net Profit         │
│                              │  │    (Excludes [A] Refills)    │
└──────────────────────────────┘  └──────────────────────────────┘
```

- **Data Flow & Edge-Case Handling**:
  - A record tagged as a **Tax Payment** never enters `operationalExpensesExclTax` (so `Total Amount on Hand` strictly excludes taxes).
  - A record tagged as a **Planta Refill** enters `operationalExpensesExclTax` (deducted from `Total Amount on Hand`) and never enters `profitExpensesTotal` (so `Actual Net Profit` never double-counts tank `Puhunan`).
  - A **General Store Expense** (including `Permits`, `Rent`, `Electricity`, `Delivery Fuel`, `Repairs`, `Supplies`, `Other`) enters **both** `operationalExpensesExclTax` and `profitExpensesTotal`.
  - Daily Ledger filter pills, 8-column table with inline editable **Notes**, per-date **Daily Ledger Notes**, **Separate Tax Payments**, **Multi-Planta refills**, **Universal Editable Dates**, and Capacitor APK hooks remain completely unchanged.
- **Interactive Mapping**:
  - Changing the Daily Ledger date (`Prev`, date picker, `Today`, `Next`), adding/editing/voiding any Sale, Utang Payment, Refill, Store Expense, or Tax Payment immediately recalculates both `Total Amount on Hand` and `Actual Net Profit`.
  - Changing the Reports date preset (`Today`, `Weekly`, `Monthly`, `Custom`) or dragging any What-If slider immediately recomputes KPIs, the trend chart's `Net Profit` line, and 30-day profit projections using `grossProfit − profitExpensesTotal`.
