## Screenshots

<table>
  <tr>
    <td align="center"><b>Overview</b><br><img src="screenshots/Overview.png" alt="Overview" width="100%"></td>
    <td align="center"><b>Decision Center</b><br><img src="screenshots/Decision%20Center.png" alt="Decision Center" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><b>Products</b><br><img src="screenshots/Products.png" alt="Products" width="100%"></td>
    <td align="center"><b>Customer Insights</b><br><img src="screenshots/Customer%20Insights.png" alt="Customer Insights" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><b>Data Management</b><br><img src="screenshots/Data%20Management.png" alt="Data Management" width="100%"></td>
    <td align="center"><b>Settings</b><br><img src="screenshots/Settings.png" alt="Settings" width="100%"></td>
  </tr>
</table>

# ProdGuide — Product Decision Intelligence

ProdGuide turns product, sales, review, and return CSVs into clear, explainable product decisions. A deterministic backend computes all financial, inventory, sentiment, and rule-based metrics; [Groq](https://console.groq.com/) is used **only** to interpret that calculated evidence, tag complaint themes once per review, and power the "Ask ProdGuide" assistant.

The dashboard works completely without a Groq API key.

## Features

- **Five explicit recommendation statuses**: `IMPROVE`, `REVIEW_FOR_DISCONTINUATION`, `RESTOCK`, `MONITOR`, `MAINTAIN`, with a documented priority order and secondary warnings for lower-priority triggers.
- **Explainable evidence**: every recommendation includes the reasons, suggested next steps, and an evidence-strength rating (High / Medium / Low, reflecting data completeness — not statistical certainty).
- **Latest-sale-date anchoring**: all recent and comparison windows are measured backwards from the latest sale date in the dataset, never from today's date.
- **Deterministic financial metrics**: net revenue = gross sales − discounts − refunds; gross profit = net revenue − COGS; gross margin = gross profit ÷ net revenue × 100.
- **Inventory intelligence**: optional `lead_time_days` in `Products.csv` with a configurable default, stock coverage, reorder-level checks, and suggested reorder quantities. When there are no recent sales, coverage shows **"No recent sales"** instead of dividing by zero.
- **CSV data management**: CSV preview, required-column validation, duplicate and invalid-reference detection, transactional `append` / `replace` imports, downloadable templates, import history, and record inspection.
- **Removable synthetic demo dataset**: 12 INR-priced products, 120 days, 183 reviews, 187 returns, and 3,759 sales rows shaped to exhibit every decision status.
- **Groq AI (optional)**: one-time review tagging stored in SQLite with backend-computed theme counts, cached product insight explanations, and a grounded assistant drawer. Friendly handling for missing/invalid keys, rate limits, timeouts, and API errors.
- **Settings**: configurable decision thresholds, target stock coverage, default lead time, period lengths, and a toggle for whether returned units can be resold.

## Tech stack

| Layer | Technologies |
| --- | --- |
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, shadcn-style UI primitives, Lucide icons, Recharts, React Router |
| Backend | Node.js, Express, TypeScript, Zod, Multer, PapaParse, Groq official JS/TS SDK (`groq-sdk`), date-fns |
| Storage | SQLite via `better-sqlite3` (WAL mode, foreign keys, indexed tables) |
| Tests | Vitest |

## Quick start

Requirements: Node.js 20+ and npm.

```bash
npm install
cp .env.example .env          # optional: add GROQ_API_KEY to enable AI features
npm run db:init               # create SQLite schema
npm run seed:demo             # load the synthetic demo dataset (optional)
npm run dev                   # React on http://localhost:5173, API on http://localhost:5001
```

Vite proxies `/api` to the backend on port 5001 during development.

### Production build

```bash
npm run build                 # compiles server and bundles client into client/dist
npm start                     # Express serves /api and client/dist on PORT (default 5001)
```

### Environment variables

See `.env.example`:

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `GROQ_API_KEY` | No | — | Backend-only Groq API key. Never exposed to the browser or logged. |
| `GROQ_MODEL` | No | `openai/gpt-oss-120b` | Groq chat model used for AI calls (must be a model currently available on your Groq account). |
| `PORT` | No | `5001` | HTTP port for the Express server (5000 is often occupied by macOS AirPlay Receiver). |
| `DATABASE_PATH` | No | `server/data/prodguide.db` | SQLite file location. |

Without `GROQ_API_KEY`, all dashboards, analytics, and recommendations work normally; AI actions return a friendly "Groq API is not configured" message, and complaint theme counts show as **unavailable**.

## CSV datasets

Download ready-to-use templates from **Data Management → Template** or `GET /api/import/templates/:dataset` (`products`, `sales`, `reviews`, `returns`).

### Products.csv

| Column | Required | Notes |
| --- | --- | --- |
| `product_id` | Yes | Unique product identifier |
| `product_name` | Yes | |
| `category` | Yes | |
| `unit_cost` | Yes | Non-negative number |
| `selling_price` | Yes | Non-negative number |
| `current_stock` | Yes | Non-negative integer |
| `reorder_level` | Yes | Non-negative integer |
| `lead_time_days` | No | Non-negative integer; falls back to `default_lead_time_days` setting (default 7) |
| `monthly_holding_cost_per_unit` | No | Used as evidence for discontinuation review |

### Sales.csv

| Column | Required | Notes |
| --- | --- | --- |
| `date` | Yes | `YYYY-MM-DD` |
| `order_id` | Yes | Shared order IDs identify bundle / cross-sell associations |
| `product_id` | Yes | Must exist in Products |
| `quantity` | Yes | Positive integer |
| `unit_price` | No | Defaults to the product's `selling_price` |
| `discount_amount` | No | Non-negative number; default 0 |

### Reviews.csv

| Column | Required | Notes |
| --- | --- | --- |
| `review_id` | Yes | Unique review identifier |
| `product_id` | Yes | Must exist in Products |
| `review_date` | Yes | `YYYY-MM-DD` |
| `rating` | Yes | Integer 1–5 (1–2 negative, 3 neutral, 4–5 positive) |
| `review_text` | Yes | Actual review text |
| `verified_purchase` | No | Boolean flag |

### Returns.csv

| Column | Required | Notes |
| --- | --- | --- |
| `return_id` | Yes | Unique return identifier |
| `product_id` | Yes | Must exist in Products |
| `return_date` | Yes | `YYYY-MM-DD` |
| `quantity` | Yes | Positive integer |
| `refund_amount` | Yes | Non-negative number; subtracted from net revenue |
| `order_id` | No | Optional reference to the original order |
| `return_reason` | No | Counted in top return reasons |

**Import rules**

- Upload files via multipart field `file` (with `mode=replace|append`), or send JSON `{ "csvText": "...", "filename": "...", "mode": "append" }`.
- `append` skips duplicate primary keys and reports row-level errors and warnings. `replace` clears the target dataset first; replacing `products` also clears dependent sales, reviews, and returns to preserve referential integrity.
- Every import runs in a SQLite transaction: invalid data is rejected without corrupting existing data.
- Missing optional datasets are flagged in the UI — never silently treated as complete zero-evidence data.
- Use **Remove All Data** in Data Management to delete demo or imported records before loading your own.

## Decision engine

### Priority order

When multiple rules match, the primary decision follows this order:

1. `IMPROVE` — customer complaints (negative review share / return rate above thresholds) on a product with sales evidence.
2. `REVIEW_FOR_DISCONTINUATION` — prolonged weak demand combined with poor profitability or high holding cost. Always framed as a **human review**, never an automatic decision, and warns about profitability and cross-sell/bundle impact.
3. `RESTOCK` — active demand, positive gross margin, and low stock coverage / below reorder level.
4. `MONITOR` — mixed or changing signals, or insufficient data (with an explicit explanation).
5. `MAINTAIN` — healthy, stable performance with no immediate action.

Lower-priority matched rules are preserved as **secondary warnings** on the Decision Center and Product Details pages.

### Key calculation rules

- **Net revenue** = gross sales − discounts − refunds. **Gross profit** = net revenue − COGS.
- **Recent period** (default 30 days) and **comparison period** (default 30 days) are anchored to `MAX(sales.date)`, not the current date.
- **Average daily sales** = recent units ÷ `recent_period_days`.
- **Stock coverage** = sellable stock ÷ average daily sales; `null` (displayed as **"No recent sales"**) when average daily sales is 0.
- **Lead time** comes from `Products.csv` or `default_lead_time_days`, and is included in restock triggers and reorder quantity calculations.
- **Returned units** can be excluded from sellable stock via the `assume_returns_unsellable` setting (on by default): returned units are subtracted from `current_stock` for coverage, reorder-level checks, and suggested reorder quantity.
- **Cross-sell / bundle associations** are derived from co-occurrence in shared `order_id` values and are explicitly described as association, not causation.
- **Complaint themes** are counted by the backend from Groq review tags stored once per review (`reviews.ai_analyzed_at`, `reviews.complaint_theme`). Without stored tags, theme counts are marked unavailable.

All thresholds can be adjusted in **Settings & Methodology**.

## Groq AI integration

1. Copy `.env.example` to `.env` and set `GROQ_API_KEY` (and optionally `GROQ_MODEL`).
2. Restart the server. Settings → Groq shows the configured status, active model, and a **Verify connection** button.
3. **Analyse review themes** (Customer Insights / Settings / Data Management) tags each untagged review once via Groq and persists the result in SQLite; the backend then counts themes.
4. **Product Details → Generate** creates a grounded explanation of the calculated evidence, cached in `ai_insight_cache` keyed by an evidence fingerprint.
5. **Ask ProdGuide** answers questions using targeted slices of calculated evidence, returning `factsUsed`, `interpretation`, and `insufficientEvidenceNote`.

Security and resilience:

- `GROQ_API_KEY` is read only on the server and is never returned by any endpoint, sent to the browser, or logged.
- Missing keys, invalid/expired keys (401), rate limits (429), timeouts, and malformed responses map to friendly user messages via `GroqUnavailableError` (HTTP 503).
- Model responses are validated with Zod; strict JSON schema is used when the configured model supports it, with a `json_object` + Zod validation fallback.

## Pages

| Route | Purpose |
| --- | --- |
| `/` | Overview: KPIs, decision counts, revenue/profit trend, category breakdown, attention list |
| `/decisions` | Decision Center: filterable, sortable table/card view of all decisions and secondary warnings |
| `/products` | Product catalog with pricing, stock, coverage, trend, and decision badge |
| `/products/:id` | Product Details: evidence, sales/review charts, actual negative review excerpts, cross-sell, returns, AI explanation |
| `/customer-insights` | Sentiment, rating distribution, complaint themes, review excerpts, one-time theme tagging |
| `/sales-profitability` | Revenue, discounts, refunds, COGS, margins, trends, category and product tables |
| `/data` | CSV uploaders, preview/validation, templates, demo loading, record inspection, import history |
| `/settings` | Decision parameters, methodology, Groq status and connection check |

## API reference

All routes are mounted under `/api`:

- `GET /health`, `GET /dashboard`, `GET /products`, `GET /products/:id`, `GET /products/:id/analytics`, `GET /products/:id/recommendation`, `GET /decisions`
- `GET /sales/analytics`, `GET /reviews/analytics`, `GET /returns/analytics`
- `POST /import/products`, `POST /import/sales`, `POST /import/reviews`, `POST /import/returns`, `POST /import/demo`, `GET /import/status`, `GET /import/history`, `GET /import/templates/:dataset`
- `GET /data/records/:table`, `DELETE /data`, `POST /data/demo/remove`
- `GET /settings`, `POST /settings`
- `GET /ai/status`, `POST /ai/tag-reviews`, `POST /ai/product-insights`, `POST /ai/assistant`

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Run server and client concurrently |
| `npm run build` | Typecheck and build server + client |
| `npm start` | Run compiled production server (serves built client) |
| `npm test` | Run Vitest suite |
| `npm run typecheck` | Typecheck both workspaces |
| `npm run db:init` | Initialize SQLite schema |
| `npm run seed:demo` | Replace data with the synthetic demo dataset |

## Tests

`npm test` runs Vitest covering:

- Gross profit, gross margin, net revenue (discounts and refunds), COGS, and return rate from imported CSVs
- Stock coverage, `default_lead_time_days`, suggested reorder quantity, and `"No recent sales"` handling
- Unsellable-returns setting effect on sellable stock and reorder quantity
- Sales trend and growth measured from the latest sale date (not today)
- Recommendation classification, priority order, secondary warnings, insufficient data → `MONITOR`, and discontinuation safeguards
- CSV validation: missing required columns, unknown product references, duplicate rows, and transactional replace rollback
- Demo dataset generation across all five recommendation statuses

## Project structure

```text
server/
  src/
    app.ts                 Express app, static frontend serving, error middleware
    index.ts               Server entrypoint
    routes/index.ts        REST API
    db/{schema,index}.ts   SQLite schema and connection helpers
    services/
      analyticsService.ts       Deterministic metrics, dashboard, product detail
      recommendationService.ts  Five-status rule engine
      importService.ts          CSV parsing, validation, transactional imports
      demoDataService.ts        Synthetic demo generator
      settingsService.ts        Configurable thresholds and defaults
      groqService.ts            Groq calls, review tagging, insights, assistant
    scripts/{initDb,seedDemo}.ts
    __tests__/analytics.test.ts
client/
  src/
    App.tsx, main.tsx, index.css
    components/            Layout, shared UI, primitives, AskProdGuide drawer
    hooks/useApi.ts
    lib/{api,utils}.ts
    pages/                 Overview, DecisionCenter, Products, ProductDetails,
                           CustomerInsights, SalesProfitability, DataManagement, Settings
```
