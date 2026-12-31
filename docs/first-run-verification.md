# First-run release checks

Use the project virtual environment and fictional fixtures. Run from the repository root.
Pytest uses disposable profiles and databases, including for CLI subprocesses.

```sh
python -B -m pip install -r requirements-dev.txt
python -B -m pytest
```

Check these cases in the test results.

- [Legacy adoption and encrypted restore](../tests/test_alembic_compat.py) compare the v2
  ledger and sources, report selection, ordered rules and revisions, history, edits and savings
  before and after migration. The active profile keeps both cards with the same last four digits
  linked to one bill. Both dated balances belong to the bank. A second upgrade leaves the file
  byte-identical. The single pre-upgrade snapshot passes integrity checks and upgrades independently.
- [Initialization and rollback](../tests/test_initialization.py) cover empty and demo households,
  v1 adoption, missing profiles and a forced migration failure. Check that the original database
  and its snapshot survive and that retry succeeds.
- [Restore failures](../tests/test_portable.py) cover incorrect passphrases and truncated archives.
  [Onboarding](../tests/test_onboarding.py), [Finish](../tests/test_onboarding_finish.py) and
  [Settings](../tests/test_settings_plan.py) verify saved drafts, failed writes, retry and conflicts.

From `frontend/`, install dependencies and Chromium, then run the production journeys headlessly.

```sh
npm ci
npx playwright install chromium
npm run check
npm run test:e2e -- e2e/setup.spec.ts e2e/onboarding.spec.ts --repeat-each=2
npm run test:e2e -- e2e/fixtures.spec.ts e2e/sandbox.spec.ts
```

- [Monthly calculations](../frontend/tests/monthly.test.ts) check the v2 example in cents.
  January is confirmed, February has an unknown card payment and March retains the rent override
  and explicit zero remaining. After the 1,250 statement and 5,000 reserve, 33,750 remains.
- Each [onboarding run](../frontend/e2e/onboarding.spec.ts) starts at Welcome, resumes a saved
  draft, finishes the plan and changes the reserve to $625.25 in Settings. A fresh browser context
  must show the saved reserve. The next run starts with a blank household.
- [Fixture failure](../frontend/e2e/fixtures.spec.ts) and [sandbox cleanup](../frontend/e2e/sandbox.spec.ts)
  exercise callback errors, interrupted sessions and failed navigation. Check that private files
  are removed and the sandbox server and browser stop.

Record the commit, commands, pass counts and any failures in the release notes. Keep fixture
databases, backups, reports and browser traces local.
