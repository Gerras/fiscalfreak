# FiscalFreak

This local application tracks actual cash and credit-card spending and a separate recurring budget. All amounts are CAD unless explicitly stated. Never publish or commit raw transaction exports, normalized data, reports, personal configurations, the SQLite database or backups. Do not connect to banks unless explicitly requested. Work locally.

The authoritative store is `data/finance.db`. The original JSON files in `data/config/` are legacy migration inputs. For merchant or recurring changes, export a fresh working copy using `python -B finance_db.py export merchants data/config/merchants-edit.json`, edit it, and import with `python -B finance_db.py import merchants data/config/merchants-edit.json`. Substitute `recurring` for `merchants` for the recurring register. Preserve the revision sidecar and use a fresh working filename for each edit. Re-run analysis to refresh reports.

Paths below assume the default `DATA_DIR=./data`. Honor settings in the local `.env` and environment. Run Python commands with the project virtual environment. Never stage personal settings, raw or converted exports, report snapshots or database backups. Only fictional examples and synthetic fixtures belong in the repository. Run `python -B scripts/check_staged.py --all` and review the index before committing.

For a new installation use `python setup.py` (or `python3 setup.py` on macOS and Linux). The setup, start, backup and restore commands select the project environment automatically. Keep the household profile at `config/household.local.json` or the path selected by `FINANCE_PROFILE`. The tracked example is fictional. Preserve existing account IDs and the order of bills. For a transfer between machines use the encrypted backup and restore scripts documented in README.md.

## Backend tests

Use the project virtual environment. Install test dependencies with
`python -B -m pip install -r requirements-dev.txt` and run `python -B -m pytest` from the root.
Use native pytest functions under `tests/`. Never load personal files, access a bank or start a
live dashboard. The collection hook selects a fictional profile before test imports.

- Name the behavior and expected result. Use plain assertions, `pytest.raises` and
  `pytest.mark.parametrize` with descriptive IDs for independent cases. Keep dates, amounts and
  expected results visible. Use fresh, fictional records from small functions for repeated inputs.
- Call calculations directly. Test services with `household_db` and check persisted state in a
  new transaction. Use `migrated_db` for a schema without seed data or a reports directory.
  Use `household_dir` for initialization and `tmp_path` for other files. Use `monkeypatch` to
  isolate external effects. Keep real subprocess tests for CLI behavior and mark slow scenarios
  with `pytest.mark.slow`.
- Use `pytest.mark.api` and `pytest.mark.anyio` on async API tests. Request `client` or
  `migrated_client` from `tests/conftest.py`. Exercise FastAPI through HTTPX, verify exact status
  codes and response bodies, and read back saved state after writes, conflicts and rejections.
  Keep simultaneous writes concurrent and check the winning revision.
- Run focused cases during edits. Run the full suite before submitting. Keep OpenAPI checks
  independent of a prior frontend build or generated file.

## Frontend quality

Work in `frontend/` with npm and the committed lockfile. Use Biome for formatting, import organization and linting. Run `npm run lint:fix` for safe fixes, `npm run format` to format and `npm run check` before opening a PR. Keep generated API code untouched. Regenerate it from the Python schema with `npm run api:generate`.

Use two spaces and a 100-column target. Biome warns at 200 lines and enforces a 250-line limit. Extract cohesive components, hooks or helpers before reaching the limit. Name resource limits with units. Add a short JSDoc comment above new or changed named functions, interfaces and type aliases explaining their purpose and any important side effects.

Prefer Vitest integration tests with React Testing Library, user-event, a fresh query cache and MSW at the HTTP boundary. Use generated API types for synthetic fixtures. Keep focused unit tests for calculations, date boundaries and URL state. Never load household data or contact a running dashboard in tests.

### Vitest integration tests

Give each test one behavior and a name that describes the expected outcome. Several assertions
can verify that outcome. Start on the relevant page with a saved draft from MSW and `renderPage`.
Keep the full journey in Playwright.

Name driver modules `<feature>Driver.ts` and import them as `<Feature>Driver` so the driver is
easy to spot in each test. Follow `frontend/tests/planDriver.ts` and the examples in
`frontend/tests/setupPlan.test.tsx`. Group related interactions in small typed functions. Await
dependent actions in order, locate controls by role or label and scope repeated rows with `within`.
Use `findBy` for elements that appear asynchronously. Keep simple clicks, the inputs that matter
and the expected results visible in the test. Keep MSW handlers and test data separate from drivers.

```ts
import * as PlanDriver from "./planDriver";
import { createBillDraft, createIncomeSectionDraft } from "./planFixtures";

test("a paid bill saves an explicit zero remaining", async () => {
  const { user, saves, addBill } = await PlanDriver.open("bills", {
    income: createIncomeSectionDraft(),
  });
  const bill = await addBill(createBillDraft());
  await user.type(bill.getByLabelText(/Remaining/), "0");
  await user.click(PlanDriver.button("Continue"));
  expect(await screen.findByRole("heading", { name: "Recurring expenses" })).toBeVisible();
  expect(saves.at(-1)?.draft.bills?.rows?.[0].remaining).toBe("0");
});
```

### Frontend test data factories

Use `create<TypeName>(overrides: Partial<TypeName> = {}): TypeName` for reusable frontend
fixtures. Import the type from the generated API when available. See `frontend/tests/planFixtures.ts`.

- Return valid, deterministic fictional defaults. Create fresh nested objects and arrays on every call.
- Spread `...overrides` last. Overrides replace whole fields. Compose nested factories instead of deep merging.
- Set only scenario-specific values in the test. Give multiple records distinct, explicit IDs and use
  those IDs when linking them. Keep expected values independent of the factory.

```ts
const tv = createServiceDraft();
const paidTv = createServiceDraft({ remaining: "0" });
```

### Playwright journeys

Use Playwright for a few important journeys through the production build. Import `test` and `expect` from `frontend/e2e/fixtures.ts`. The fixture restricts traffic to the test server and gives each test its own disposable SQLite database. Use `test.use({ mode: "empty" })` for onboarding.

Follow the Page Object Model (POM) in `frontend/e2e/pages/wizard.ts` and `frontend/e2e/setup.spec.ts` when writing new journeys.

- Create the page object with the test's `page`. Keep reusable locators in the page object, prefer roles and labels, and expose the locators the spec needs for assertions.
- Group related actions into typed methods named for user tasks, such as adding a cash account. Use `test.step()` to name these tasks in reports and traces. Await dependent actions in order. A single click rarely needs its own method.
- Keep fictional inputs and expected outcomes visible in the spec. A page object can check that navigation reached the right screen. Use Playwright's retrying assertions and avoid fixed sleeps.

For example, once the wizard reaches Accounts, the spec can show exactly what should survive a reload.

```ts
await wizard.addCashAccount({ name: "Wallet", openingBalance: "3." });
await wizard.saveAndResume({ reload: true });
await expect(wizard.openingBalance).toHaveValue("3.");
```

From `frontend/`, run `npm run test:e2e -- e2e/setup.spec.ts --repeat-each=2` to exercise the wizard twice or `npm run check:all` for the full frontend suite.

## Monthly workflow
Read the ignored file `AGENTS.local.md` when present for household-specific intake notes. During each intake refresh the Monthly planner from the user's Google Sheet using the Google Sheets connector. Resolve the local profile from `settings.py` and read its `googleSheets.documentId` and `monthlyTabId` without disclosing them. Skip the refresh if no sheet is configured. When configured, read metadata, then read the matching Monthly tab, rows 1–14 from A through the last month header, as UNFORMATTED_VALUE. Pass the JSON values array on stdin to `python -B monthly.py YYYY-MM-DD` using the local date represented by column B. Check that B represents this month before advancing the date. If the sheet is stale or unavailable, retain the last snapshot and report its age. Keep the sheet read-only and preserve local overrides in SQLite. Run `python -B convert_exports.py` for staged bank and card CSVs before analysis. Check statement balances and due dates from `data/imports/statements/` against Monthly. Identify missing or unrecognized PDFs and use sheet amounts as fallback. Keep card spending and payments separate from statement balances.

1. Put new exports in `data/imports/`. Preserve the original files. Re-running all inputs is intentional; the analyzer merges overlapping exports.
2. Run `python analyze.py` (or `python3 analyze.py`). Check the local React dashboard or `/api/dashboard` and inspect `data/reports/review.csv` and `data/reports/ledger.csv`. Run `python -B -m pytest`.
3. For new merchant classifications ask the user on meaningful uncertainty, then update the merchant rules (ordered regex rules, first match wins). Re-run. Do not alter raw records. For account-specific or one-time exceptions put date/account/amount constraints on a rule before any broader rule.
4. Maintain the recurring register separately from historical categorization. Track active monthly and annual items, expected renewal, billing date, changed prices, cancelled items with final payment and unclear charges. Forecasts must not override actual ledger charges. Keep a record of user-confirmed status changes. Check the statement closing date for each card. CSV transaction dates can differ from posting dates.
5. To compare particular ranges, run e.g. `python analyze.py --start 2027-03-18 --end 2027-04-17`. Calendar month is default; use `--cycle-day 17` for an estimated cycle ending on the 26th (transaction dates, not exact bank statement posting). Review coverage warnings before comparing months.
6. For all providers, support the documented canonical CSV format and create/validate an adapter when given a new bank file format. Account IDs must remain stable; never combine accounts because last four digits alone happen to match. Confirm account identity and signed amount convention. Mark matched transfers explicitly; ambiguous transfers/cash withdrawals go to review. Unknown format fails visibly. The analyzer does not automatically match transfers across banks.
7. Always separate actual vs forecast, use net purchases less merchant refunds, exclude card payments and confirmed transfers, highlight changed subscriptions and groceries by retailer. Compare complete months, or the same elapsed days when explicitly requested; flag differences in coverage. Explain any assumptions and unknowns.

The recurring register records the last known budget. Confirm account status with the user when needed.
