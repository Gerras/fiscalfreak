<p align="center">
  <img src="frontend/public/assets/fiscalfreak.png" alt="A wide-eyed raccoon clutching a receipt" width="168">
</p>
<h1 align="center">FiscalFreak</h1>
<p align="center"><strong>Get weirdly into your finances.</strong></p>

FiscalFreak is a local household budget dashboard for Windows. Import your bank and credit card exports, see what you spent, and work out how much cash is left after bills. Your records stay in a SQLite database on your computer. You never need to connect a bank account.

- **Explore spending** by month, day, category, merchant and account. Check which purchases and refunds make up each monthly total.
- **Keep tabs on subscriptions** by comparing actual charges with monthly, quarterly and annual budgets.
- **Plan payday** with separate totals for bills due by the 15th and by month-end. Set a reserve and see what remains.
- **Give savings a job** by assigning money to goals and tracking the amount still available.

The dashboard uses Canadian dollars. Try the fictional demo in a separate checkout to explore all nine tabs without importing personal data.

## Explore a month

Select a bar or a month in Overview to open Spending for that period. You can also use the month selector or arrows in Spending. The dates shown follow the same calendar or billing cycle as Overview.

Select a day, category or merchant to narrow the transaction table. Combine those filters with an account or a search for a merchant or statement description. The category and merchant lists narrow each other. Selecting a day clears incompatible choices. Remove individual filters above the table or use **Clear filters**. The count and net total include every match across pages. The cards and daily chart describe the full selected period.

The address bar keeps the month, day and category. Account, merchant and search filters are sent only to the local API and stay out of bookmarks and browser storage. Opening Spending without a month restores the last month selected in that browser, or the latest available period on a first visit.

### Working with tables

Select a column heading to sort the full result. **Columns** lets you hide fields or restore them. Tables start with 25 rows per page. Choose 10, 25, 50 or 100 rows when available. The browser remembers the size and hidden columns separately for each table. Bookmarks retain the page and sort order. Changing a filter or sort starts on page one.

Spending transactions and Needs review load one page at a time. Use **Print all rows** on a multi-page result to prepare every matching row before the print dialog opens. The browser's normal print command includes the current page of these tables. Review CSV and Full ledger CSV still include the entire report range. Smaller reports page locally. The Monthly bill and settings editors keep all bills in their original order.

## First install on Windows

Install Git, Python 3.13 and Node.js with npm. Python 3.13 and Node.js 26 were used for testing. In PowerShell, clone the repository and enter the project folder.

```powershell
git clone https://github.com/Gerras/fiscalfreak.git
Set-Location fiscalfreak
```

Choose **one** setup mode.

| Goal | Command |
| --- | --- |
| New, empty household | `.\scripts\setup.ps1` |
| Explore with fictional transactions in a separate checkout | `.\scripts\setup.ps1 -Demo` |
| Move your household from another computer | `.\scripts\setup.ps1 -RestoreFrom 'E:\fiscalfreak.hfb'` |

Setup creates the Python environment, installs pinned dependencies, builds the frontend and local API documentation, enables the Git hook and prepares the database. Add `-AtSignIn` to create a Windows startup shortcut on the new machine. To start immediately, run `.\scripts\start.ps1` and open [the dashboard](http://127.0.0.1:8765/). Press Ctrl+C in that terminal to stop. Use `.\scripts\start.ps1 -Background` for a hidden server. Normal use requires only Python and the built files.

## Moving your own records

1. Finish saves and imports on the old computer. From that checkout run `.\scripts\backup.ps1 -Destination 'E:\fiscalfreak.hfb'`. Choose a strong, unique passphrase. Store it separately. Losing the passphrase makes the archive unusable.
2. Transfer the encrypted `.hfb` file separately from Git. Use the restore setup command above in a fresh checkout. For an already installed, untouched empty household with the server stopped, use `.\scripts\restore.ps1 -Backup 'E:\fiscalfreak.hfb'`.
3. Start the dashboard, check the balances and history, and verify the ledger. Keep the old computer's copy until the checks pass. Use one active copy at a time. Changes on different computers are independent.

The portable backup contains a consistent SQLite copy, the active household profile, original exports, statements and legacy configuration under the data folder. Reports are rebuilt on restore. Machine settings, dependencies, old backup snapshots and the sign-in shortcut stay on their original machine. The archive uses [Fernet with Argon2id](https://cryptography.io/en/latest/fernet/#using-passwords-with-fernet) and supports up to 512 MiB of input. Restore refuses to overwrite a populated household or a different local profile. For an automatic filename in the private backups folder, omit `-Destination`.

`python -B finance_db.py backup` and automatic snapshots in `data/backups/` are **unencrypted, database-only** recovery copies. Protect the entire data folder. Keep a separate encrypted backup before changing machines. A fresh installation never requires the old JSON files.

## Local settings and Git

| Location | Purpose |
| --- | --- |
| `.env.example` | Tracked template for machine defaults |
| `.env` | Ignored local settings. Default `APP_HOST=127.0.0.1`, `APP_PORT=8765`, `DATA_DIR=./data` and `CURRENCY=CAD` |
| `config/household.example.json` | Tracked, fictional account and bill mappings |
| `config/household.local.json` | Ignored profile for your account identifiers, bill rules and optional Google Sheets IDs |
| `data/finance.db` | Ledger, imported rows, coverage, account balances, statements, rules, payment confirmations, Monthly history and overrides, savings |
| `data/imports/` | Original CSVs, converted CSVs, staged input and statement PDFs |
| `data/config/` | Private legacy JSON inputs and exported edits |
| `data/reports/` | Generated CSV and JSON exports for local inspection |

For a new household, copy the example profile to the local filename and edit only the local copy. Leave both Sheets IDs empty to omit the link. The planner currently supports nine ordered bills. Preserve the order and stable account IDs once records exist. Billing defaults include which bills count by the 15th, in monthly history and in rollover. Review card mappings before importing. Settings are read when Python starts.

Paths can be absolute or relative to the project. Process environment variables override `.env`. To store your data outside the repository set `DATA_DIR` and optionally `FINANCE_PROFILE` in `.env`. Keep custom private paths outside the checkout or add them to local Git exclusions. An explicitly configured profile must exist before normal use. A change of directory selects a different household. It does not move any records.

Before committing, review `git status --short` and `git diff --cached`. Run `python -B scripts/check_staged.py --all` to check the entire index. The hook checks staged files and common identifying patterns, including the local profile where present. Manual review still matters. Keep all bank files, generated reports, real profiles, logs and backups out of Git. The built frontend, generated client and OpenAPI output are reproducible and ignored.

## Monthly intake

Use the virtual environment's Python for all commands. On Windows use `.\.venv\Scripts\python.exe` in place of `python` or activate it first.

1. Keep originals. Place direct card or canonical exports in `data/imports/`, supported bank and card exports for conversion in `data/imports/new-accounts/`, and PDF statements in `data/imports/statements/`.
2. For a linked Monthly sheet, refresh its read-only snapshot through the authorized intake workflow in [AGENTS.md](AGENTS.md). Google Sheets access is separate from the app. A restore retains the latest imported snapshot.
3. Run `python -B convert_exports.py` for staged exports and `python -B analyze.py`. Reload the dashboard. Use **Save on PC** for changes in Monthly and Savings. A conflict means another tab has saved a newer revision.
4. Open [Review](http://127.0.0.1:8765/#review) to check flagged transactions, coverage by account and excluded movements. You can download the review queue and full ledger as CSV files.

React is the only dashboard. FastAPI reads all nine tabs and both CSV downloads directly from SQLite. The app works without a `data/reports/` directory. The old standalone HTML snapshot is retired. Any previously generated copies contain private data and will no longer update.

To edit rules, export a new working file using `python -B finance_db.py export merchants data/config/merchants-edit.json`. Keep its revision sidecar, edit the JSON, then run `python -B finance_db.py import merchants data/config/merchants-edit.json`. Substitute `recurring` for subscription changes. Use a new filename each time. Run `python -B analyze.py` to apply merchant rules to existing transactions. Recurring changes appear when you reload the dashboard.

Run `python -B finance_db.py reports` to export `summary.json`, `ledger.csv` and `review.csv` from SQLite using the current selection. This leaves pending imports untouched.

The analyzer merges overlapping files using the maximum multiplicity of matching transactions in each file. Keep distinct stable account IDs even where card endings match. Review ambiguous duplicates, transfers and cash withdrawals. Net spending includes purchases less merchant refunds and excludes confirmed transfers and card payments. Pending items are excluded by default.

For canonical UTF-8 CSV use the following columns.

```csv
date,account,merchant,amount,status,kind
2027-01-01,checking-1,Market,45.00,posted,expense
2027-01-02,checking-1,Salary,-1000.00,posted,income
2027-01-03,checking-1,Card payment,100.00,posted,transfer
2027-01-04,checking-1,Refund,-5.00,posted,refund
```

Amounts are in CAD with positive expenses and negative credits. Use ISO dates, posted or pending status and expense, refund, income, transfer, reward, review or a blank kind. Optional coverage_start and coverage_end columns give inclusive file coverage. Keep raw files for conversion out of the top-level imports folder. Unrecognized formats require a validated adapter.

Options include `--start YYYY-MM-DD --end YYYY-MM-DD`, `--cycle-day 17`, `--include-pending` and `--as-of YYYY-MM-DD`. When you use the default input and output folders, SQLite remembers these options for the spending tabs and downloads. Run `python -B analyze.py` without filters to reset them. The forecast uses today unless you specify `--as-of`.

Cycle periods use transaction dates and are approximate. Coverage without explicit export dates is inferred from observed dates. On Spending, daily averages include days without purchases and count through today for the current period. After a period ends, Spending compares its recorded net total with the previous period's total, even when the periods have different lengths. A partial coverage warning means missing transactions could affect the results.

## Maintenance and development

To upgrade an existing installation, stop the server, run `.\scripts\setup.ps1` and restart with `.\scripts\start.ps1`. Setup rebuilds the app and runs `python -B finance_db.py upgrade`. The upgrade takes a database backup before adding report options in schema version 2. Existing databases start with all dates, calendar months and posted transactions.

The legacy `migrate` command is for importing old JSON inputs from `data/config/` and original exports into a missing database. Never run the legacy migration to initialize a new empty household. Use `init` for that purpose. Use the restore script for encrypted archives.

FastAPI serves the React and Tailwind dashboard on the loopback interface. The API uses integer CAD cents. See [the local API documentation](http://127.0.0.1:8765/docs) and [OpenAPI specification](http://127.0.0.1:8765/openapi.json). Interactive PUT requests save to the local database. Update `backend/schemas.py` and `backend/main.py`, keep operation IDs stable, then regenerate the client.

Reports use TanStack Table v9 and TanStack Query. The generated client reads the following local endpoints.

| Endpoint | Contents |
|---|---|
| `GET /api/dashboard` | Periods, forecasts, coverage and review count. Read flagged rows from `/api/review`. |
| `GET /api/spending/summary` | Full-period daily totals, largest purchase, accounts and linked filter choices |
| `GET /api/spending/transactions` | One sorted page of purchases and refunds, plus `filtered_net_cents` across every match |
| `GET /api/review` | One sorted page of flags using the same review rules as the CSV |
| `GET /api/spending` | Original full-period transaction response for existing clients |

Spending requests require a `period=YYYY-MM` key from the dashboard. Summary and transaction requests accept `day`, `category`, `merchant`, `account` and `search`. They respect the saved date range, cycle and pending policy. The two paged endpoints accept `page` (one-based), `page_size` (1–100), `sort_by` and `sort_direction` (`asc` or `desc`). Responses contain `items`, `page`, `page_size`, `total_count` and `total_pages`. Out-of-range pages fall back to the last available page, or page one with zero total pages for an empty result.

| Command inside `frontend/` | Purpose |
| --- | --- |
| `npm.cmd run api:generate` | Export OpenAPI and generate TypeScript models, Fetch functions and TanStack Query helpers |
| `npm.cmd run dev` | Run Vite with an API proxy to the local backend, including real writes |
| `npm.cmd run build` | Regenerate types, type-check and build the app and offline documentation assets |
| `npm.cmd run lint` | Check Biome formatting, imports, lint rules and the 250-line limit |
| `npm.cmd run lint:fix` | Apply safe fixes |
| `npm.cmd run format` | Format frontend code with Biome |
| `npm.cmd run typecheck` | Regenerate the API client and check TypeScript |
| `npm.cmd run check` | Run lint, type checking and frontend tests locally |
| `npm.cmd test` | Run the Vitest suite once |
| `npm.cmd run test:watch` | Re-run tests while editing |
| `npm.cmd run test:coverage` | Show V8 coverage and write `frontend/coverage/index.html` |
| `npm.cmd run test:e2e` | Build the app and run the Chromium happy paths |
| `npm.cmd run test:e2e:ui` | Build and open the interactive Playwright runner |
| `npm.cmd run check:all` | Run Biome, type checking, the production build, Vitest and Playwright |

For frontend tests, start with a feature or the dashboard in `frontend/tests/`. Use React Testing Library and user-event to check what a user can see and do. The `renderPage` helper creates a fresh TanStack Query cache. MSW intercepts requests from the generated client in jsdom, using fictional responses from `tests/fixtures.ts`. Override individual responses with `server.use` for failures and edge cases. Unhandled requests fail the test. Use small unit tests for calculation and URL rules. Coverage is diagnostic and excludes generated code and startup wiring.

For browser tests, install Playwright's Chromium once from `frontend/` with `npx.cmd playwright install chromium`. Repeat after Playwright upgrades. Each test launches an isolated browser context and its own local FastAPI server on a temporary port. It uses the example profile and a disposable SQLite database with fictional data. No running dashboard or bank exports are required. Failure traces and screenshots stay under the ignored `frontend/test-results/` directory.

After setup, run `.\.venv\Scripts\python.exe -B -m unittest discover -s tests` in the project root. Restart Python after backend changes. Refresh the page after frontend builds. Routine intake needs no frontend build.
