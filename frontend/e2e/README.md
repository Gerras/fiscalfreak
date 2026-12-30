# Onboarding smoke test

Install the project dependencies and Playwright Chromium with `npx playwright install chromium`
from `frontend/`. Run the commands below from that directory.

## Manual sandbox

Run `npm run sandbox:onboarding` to build the production app and open the welcome page in a
fresh Chromium window. Look for **Sandbox** in the tab title and use fictional data only.
You control every step. Save and resume, reload or finish setup and explore the dashboard
with the same temporary household until you close the window or press Ctrl+C.

The launcher stops its private loopback server and deletes the session directory on exit.
Run the command again for a blank household. To check cleanup and fresh starts automatically,
run `npm run test:e2e -- e2e/sandbox.spec.ts`.

## Automated walkthrough

- `npm run test:e2e:onboarding` builds the production app and walks through setup.
- `npm run test:e2e:onboarding -- --repeat-each=2` runs the same journey twice from scratch.
- `npm run test:e2e:onboarding -- --headed` shows the automated run in a separate Chromium window.

Each run owns a temporary SQLite database and loopback server. Reopening the dashboard uses a fresh
browser context against that same server. The fixture shuts it down and removes the directory on
success or failure. Never point this test at a running dashboard or a personal browser profile.

To inspect a failed run, pass the trace path printed by Playwright to
`npx playwright show-trace <path-to-trace.zip>`. The manual sandbox records neither traces
nor screenshots.

Keep fictional inputs and expected outcomes visible in the spec. Put locators and multi-control
actions in page objects under `pages/`. Use named `test.step` blocks for each user task so a failed
trace identifies the step. Import `test` and `expect` from the local fixtures, and wait on visible
state using Playwright assertions. Cover validation combinations in Vitest.
