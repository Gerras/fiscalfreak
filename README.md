<p align="center">
  <img src="frontend/public/assets/fiscalfreak.png" alt="A wide-eyed raccoon clutching a receipt" width="168">
</p>
<h1 align="center">FiscalFreak</h1>
<p align="center"><strong>Get weirdly into your finances.</strong></p>

FiscalFreak is a local household budget dashboard for Windows, macOS and Linux. Import your bank and credit card exports, see what you spent, and work out how much cash is left after bills. Your records stay in a SQLite database on your computer. You never need to connect a bank account.

- **Explore spending** by month, day, category, merchant and account. Check which purchases and refunds make up each monthly total.
- **Keep tabs on subscriptions** by comparing actual charges with monthly, quarterly and annual budgets.
- **Plan payday** with separate totals for bills due by the 15th and by month-end. Set a reserve and see what remains.
- **Give savings a job** by assigning money to goals and tracking the amount still available.

The dashboard uses Canadian dollars.

## Try the demo

On the welcome screen, select **Explore demo** to browse fictional spending, groceries, categories and recurring budgets. Select a month in Overview to see its purchases. **Exit demo** returns you to welcome with your saved draft intact. The preview is read-only and uses the bundled examples.

For a separate checkout with editable fictional records, use `python setup.py --demo`.

## Explore a month

Select a bar or a month in Overview to open Spending for that period. You can also use the month selector or arrows in Spending. The dates shown follow the same calendar or billing cycle as Overview.

Select a day, category or merchant to narrow the transaction table. Combine those filters with an account or a search for a merchant or statement description. The category and merchant lists narrow each other. Selecting a day clears incompatible choices. Remove individual filters above the table or use **Clear filters**. The count and net total include every match across pages. The cards and daily chart describe the full selected period.

The address bar keeps the month, day and category. Account, merchant and search filters are sent only to the local API and stay out of bookmarks and browser storage. Opening Spending without a month restores the last month selected in that browser, or the latest available period on a first visit.

### Working with tables

Select a column heading to sort the full result. **Columns** lets you hide fields or restore them. Tables start with 25 rows per page. Choose 10, 25, 50 or 100 rows when available. The browser remembers the size and hidden columns separately for each table. Bookmarks retain the page and sort order. Changing a filter or sort starts on page one.

Spending transactions and Needs review load one page at a time. Use **Print all rows** on a multi-page result to prepare every matching row before the print dialog opens. The browser's normal print command includes the current page of these tables. Review CSV and Full ledger CSV still include the entire report range. Smaller reports page locally. The Monthly bill and settings editors keep all bills in their original order.

## First install

Install Git, Python 3.13 with virtual environment support, and Node.js 26 with npm. On Debian or Ubuntu, install the matching Python venv package if your Python installation omits it.

```sh
git clone https://github.com/Gerras/fiscalfreak.git
cd fiscalfreak
```

Run one setup command from the project folder. Use `python3` on macOS and Linux if that is the name of your Python interpreter. These commands work without activating a virtual environment.

| Goal | Command |
| --- | --- |
| Start with an empty household | `python setup.py` |
| Explore fictional transactions in a separate checkout | `python setup.py --demo` |
| Restore an encrypted backup in a fresh checkout | `python setup.py --restore-from "path/to/fiscalfreak.hfb"` |

Setup creates `.venv`, installs the pinned dependencies, builds the frontend and local API documentation, enables the Git hook and prepares the database. It preserves an existing `.env`. Run `python start.py` and open [the dashboard](http://127.0.0.1:8765/), or use the address printed at startup. Press Ctrl+C to stop it.

### Background and sign-in options

- On any supported platform, `python start.py --background` launches a separate server and prints its process ID. To stop that process, use `Stop-Process -Id <PID>` on Windows or `kill <PID>` on macOS and Linux. Replace `<PID>` with the printed number after confirming it still belongs to FiscalFreak.
- On Windows, add `--at-sign-in` to the setup command to create an optional `FiscalFreak.lnk` shortcut. Existing shortcuts still work. To disable it, remove the shortcut from your Startup folder (`shell:startup`).
- On macOS and Linux, use the operating system’s login items or desktop startup settings if you want automatic startup. Run the project’s `.venv/bin/python` with the absolute path to `serve_dashboard.py`.

## Moving your own records

1. Finish saves and imports on the old computer. Run `python backup.py "path/to/fiscalfreak.hfb"` to create an encrypted backup. Omit the path to create a timestamped file under the private backups folder. Choose a strong, unique passphrase and store it separately. Losing the passphrase makes the archive unusable.
2. Transfer the encrypted `.hfb` file separately from Git. Use the restore setup command above in a fresh checkout. For an already installed, untouched empty household with the server stopped, use `python restore.py "path/to/fiscalfreak.hfb"`, or run `python restore.py` and enter the filename when prompted. Relative archive paths are resolved from the directory where you run the command.
3. Start the dashboard, check the balances and history, and verify the ledger. Keep the old computer's copy until the checks pass. Use one active copy at a time. Changes on different computers are independent.

For an untouched installation, you can also choose **Restore backup** on the welcome screen. Select the encrypted `.hfb` file, enter its passphrase and choose **Restore backup** again. The dashboard reopens the restored household or resumes its saved setup draft. Use an empty installation with no saved draft, imports or legacy configuration files.

The portable backup contains a consistent SQLite copy, the active household profile, original exports, statements and legacy configuration under the data folder. Reports are rebuilt on restore. Machine settings, dependencies, old backup snapshots and the sign-in shortcut stay on their original machine. The archive uses [Fernet with Argon2id](https://cryptography.io/en/latest/fernet/#using-passwords-with-fernet) and supports up to 512 MiB of input. Restore refuses to overwrite a populated household or a different local profile.

`python -B finance_db.py backup` and automatic snapshots in `data/backups/` are **unencrypted, database-only** recovery copies. Protect the entire data folder. Keep a separate encrypted backup before changing machines. A fresh installation never requires the old JSON files.

## Local settings and Git

| Location | Purpose |
| --- | --- |
| `.env.example` | Tracked template for machine defaults |
| `.env` | Ignored local settings. Default `APP_HOST=127.0.0.1`, `APP_PORT=8765`, `DATA_DIR=./data` and `CURRENCY=CAD` |
| `config/household.example.json` | Tracked, fictional account and bill mappings |
| `config/household.local.json` | Optional local profile for legacy account mappings and bill defaults |
| `data/finance.db` | Ledger, imported rows, coverage, account balances, statements, rules, payment confirmations, Monthly history and overrides, savings |
| `data/imports/` | Original CSVs, converted CSVs, staged input and statement PDFs |
| `data/config/` | Private legacy JSON inputs and exported edits |
| `data/reports/` | Generated CSV and JSON exports for local inspection |

Monthly reads the household's saved plan from SQLite. A household can have any number of bills, including none. Keep existing profiles for upgrades and provider-specific CSV conversion. Preserve bill order and stable account IDs once records exist. Review card mappings before importing. Settings are read when Python starts.

Paths can be absolute or relative to the project. Process environment variables override `.env`. To store your data outside the repository set `DATA_DIR` and optionally `FINANCE_PROFILE` in `.env`. Keep custom private paths outside the checkout or add them to local Git exclusions. An explicitly configured profile must exist before normal use. A change of directory selects a different household. It does not move any records.

Before committing, review `git status --short` and `git diff --cached`. Run `python -B scripts/check_staged.py --all` to check the entire index. The hook checks staged files and common identifying patterns, including the local profile where present. Manual review still matters. Keep all bank files, generated reports, real profiles, logs and backups out of Git. The built frontend, generated client and OpenAPI output are reproducible and ignored.

## Monthly intake

In **Settings**, choose an **Import format** and enter the last four digits for each bank or card account. Link each card to its statement bill. Cards sharing one payment can use the same bill. Canonical CSVs use the saved account ID directly.

1. Choose **Import files** in the dashboard header. Select up to 20 files, each up to 8 MiB and 32 MiB in total. You can select CSVs and statement PDFs together.
2. Check the preview. For CSVs, verify the accounts, source row counts and dates. For PDFs, verify the bill, full balance and payment due date. Remove files with errors, then confirm the batch.
3. Check Spending, Monthly and Review. A statement supplies an unknown obligation for its due month. Saved amounts and payment progress take precedence. The statement creates no purchase or payment.

The dashboard accepts UTF-8 canonical CSVs and exports from Scotiabank Chequing, Scotiabank Visa, BMO Mastercard and Rogers Mastercard. Keep the original chequing filename beginning with `Ultimate_Package_` and the account ending. The importer checks account matches, amounts, transaction dates and running balances where applicable.

Statement PDFs must contain readable text on the first page. Supported layouts are Scotia Momentum Visa Infinite, BMO Mastercard and Rogers Mastercard. The provider and card ending must identify one linked bill. Encrypted or scanned files, missing balances or due dates, and conflicting statements for the same bill and month require manual review. Enter unresolved amounts in Monthly.

The dashboard skips identical files and repeated statements with the same bill, amount and due date. If another tab changes the household while you review, preview the files again. Before importing new files, the dashboard backs up the database. Original bytes are stored under `data/imports/dashboard/` using content-based filenames. A failed batch leaves the ledger and plan unchanged.

### Command-line intake

For intake and developer commands, activate the virtual environment or replace `python` with `.\.venv\Scripts\python.exe` on Windows or `./.venv/bin/python` on macOS and Linux.

1. Keep originals. Place direct card or canonical exports in `data/imports/`, supported bank and card exports for conversion in `data/imports/new-accounts/`, and PDF statements in `data/imports/statements/`.
2. Run `python -B convert_exports.py` for staged exports and `python -B analyze.py`. Reload the dashboard to see the latest balances and statement amounts.
3. Open **Monthly** and select a month. Check cash, the reserve, scheduled savings and amounts still due. A missing statement can leave the cash total incomplete. Use **Save on PC** for changes in Monthly and Savings. A conflict means another tab has saved a newer revision. Open a saved month from **Monthly history** to review its plan. Earlier imports retain their original totals.
4. Open [Review](http://127.0.0.1:8765/#review) to check flagged transactions, coverage by account and excluded movements. You can download the review queue and full ledger as CSV files.

React is the only dashboard. FastAPI reads all nine tabs and both CSV downloads directly from SQLite. The app works without a `data/reports/` directory. The old standalone HTML snapshot is retired. Any previously generated copies contain private data and will no longer update.

To edit rules, export a new working file using `python -B finance_db.py export merchants data/config/merchants-edit.json`. Keep its revision sidecar, edit the JSON, then run `python -B finance_db.py import merchants data/config/merchants-edit.json`. Substitute `recurring` for subscription changes. Use a new filename each time. Run `python -B analyze.py` to apply merchant rules to existing transactions. Recurring changes appear when you reload the dashboard.

Refresh pre-upgrade recurring exports, keep each existing row’s `id` when renaming or reordering it, and omit `id` on new rows.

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

To upgrade an existing installation, stop the server, run `python setup.py` and restart with `python start.py`. Setup rebuilds the app and runs `python -B finance_db.py upgrade`. Before changing the database, the upgrade saves a snapshot in `data/backups/`. It checks legacy versions 1 and 2 against their original schemas and records the matching Alembic revision. Version 1 gains report options with the defaults of all dates, calendar months and posted transactions. Later upgrades use the revision in `alembic_version`.

The `003_planning_records` revision assigns stable IDs to recurring services and imports the active household profile once. It preserves bill order, statement links, Monthly history, overrides and report options. Use the intended profile when upgrading. A fresh installation with the example profile stays empty.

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

On Windows, if PowerShell blocks npm scripts, use `npm.cmd` and `npx.cmd` in place of `npm` and `npx`.

| Command inside `frontend/` | Purpose |
| --- | --- |
| `npm run api:generate` | Export OpenAPI and generate TypeScript models, Fetch functions and TanStack Query helpers |
| `npm run dev` | Run Vite with an API proxy to the local backend, including real writes |
| `npm run build` | Regenerate types, type-check and build the app and offline documentation assets |
| `npm run lint` | Check Biome formatting, imports, lint rules and the 250-line limit |
| `npm run lint:fix` | Apply safe fixes |
| `npm run format` | Format frontend code with Biome |
| `npm run typecheck` | Regenerate the API client and check TypeScript |
| `npm run check` | Run lint, type checking and frontend tests locally |
| `npm test` | Run the Vitest suite once |
| `npm run test:watch` | Re-run tests while editing |
| `npm run test:coverage` | Show V8 coverage and write `frontend/coverage/index.html` |
| `npm run test:e2e` | Build the app and run the Chromium happy paths |
| `npm run test:e2e:ui` | Build and open the interactive Playwright runner |
| `npm run check:all` | Run Biome, type checking, the production build, Vitest and Playwright |

For frontend tests, start with a feature or the dashboard in `frontend/tests/`. Use React Testing Library and user-event to check what a user can see and do. The `renderPage` helper creates a fresh TanStack Query cache. MSW intercepts requests from the generated client in jsdom, using fictional responses from `tests/fixtures.ts`. Override individual responses with `server.use` for failures and edge cases. Unhandled requests fail the test. Use small unit tests for calculation and URL rules. Coverage is diagnostic and excludes generated code and startup wiring.

For browser tests, install Playwright's Chromium once from `frontend/` with `npx playwright install chromium`. Repeat after Playwright upgrades. Each test launches an isolated browser context and its own local FastAPI server on a temporary port. It uses the example profile and a disposable SQLite database with fictional data. No running dashboard or bank exports are required. Failure traces and screenshots stay under the ignored `frontend/test-results/` directory.

Restart Python after backend changes. Refresh the page after frontend builds. Routine intake needs no frontend build.

### Backend tests

From the project root with the project virtual environment active, install the development
dependencies once and run pytest. Tests use fictional data. They work without running setup,
starting the dashboard, building the frontend or generating `openapi.json`.

```sh
python -B -m pip install -r requirements-dev.txt
python -B -m pytest
```

| Command | Scope |
| --- | --- |
| `python -B -m pytest --collect-only -q` | List cases without running them |
| `python -B -m pytest -m api` | FastAPI requests in process |
| `python -B -m pytest -m "not slow"` | Quick checks during development |
| `python -B -m pytest -k "two_tabs or savings_conflict"` | Simultaneous saves |
| `python -B -m pytest "tests/test_analyze.py::test_cycle_boundary[new-year-cycle]"` | One date boundary |
| `python -B -m pytest --lf` | Rerun the last failures |
| `python -B -m pytest --durations=5` | Full suite including slow tests, with timings |

Start with the smallest test that can detect the failure. See [cycle boundaries](tests/test_analyze.py)
for named cases, [recurring rules](tests/test_recurring_rules.py) for transaction rollback, and
[onboarding](tests/test_onboarding.py) for HTTP requests and concurrent saves.
[Shared fixtures](tests/conftest.py) give each database test its own SQLite file and use HTTPX
to call the application directly. See [the backend testing guidelines](AGENTS.md#backend-tests)
for fixture selection and conventions.

For database changes, update `database/models.py` and run `python -B -m database.migrations "describe the change"` to generate a revision in `migrations/versions/`. Review the generated operations, including constraints and any data changes. Keep existing revisions intact. Run `python -B -m database.migrations` to compare the upgraded schema with the models. Both commands use a temporary SQLite database.

After rebuilding tables in a batch migration, check `PRAGMA foreign_key_list(table_name)` on an upgraded copy of a legacy database. SQLAlchemy can miss `ON DELETE CASCADE` on the inline foreign keys in versions 1 and 2.
