# Onboarding smoke test

Run these commands from `frontend/` after installing the project dependencies and Playwright Chromium.

- `npm run test:e2e:onboarding` builds the production app and walks through setup.
- `npm run test:e2e:onboarding -- --repeat-each=2` runs the same journey twice from scratch.
- `npm run test:e2e:onboarding -- --headed` shows the automated run in a separate Chromium window.

Each run owns a temporary SQLite database and loopback server. Reopening the dashboard uses a fresh
browser context against that same server. The fixture shuts it down and removes the directory on
success or failure. Never point this test at a running dashboard or a personal browser profile.

Keep fictional inputs and expected outcomes visible in the spec. Put locators and multi-control
actions in page objects under `pages/`. Use named `test.step` blocks for each user task so a failed
trace identifies the step. Import `test` and `expect` from the local fixtures, and wait on visible
state using Playwright assertions. Cover validation combinations in Vitest.
