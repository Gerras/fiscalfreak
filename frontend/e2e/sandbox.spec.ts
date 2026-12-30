import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { DraftUpdate, OnboardingState } from "../src/api/generated";
import { expect, test } from "./fixtures";
import { openWelcome, runSandbox } from "./sandbox";

/** Point the worker at unrelated synthetic files and check cleanup after the session ends. */
async function checkSession(
  visit: (page: Page, origin: string, stop: () => void) => Promise<void>,
) {
  const outside = await mkdtemp(join(tmpdir(), "fiscalfreak-sandbox-check-"));
  const sentinel = join(outside, "finance.db");
  const controller = new AbortController();
  const data = process.env.DATA_DIR;
  const profile = process.env.FINANCE_PROFILE;
  process.env.DATA_DIR = outside;
  process.env.FINANCE_PROFILE = sentinel;
  try {
    await writeFile(sentinel, "synthetic");
    let folder = "";
    let origin = "";
    let disconnected = false;
    try {
      await runSandbox(controller.signal, true, async (page, server, directory) => {
        folder = directory;
        origin = server;
        page
          .context()
          .browser()
          ?.once("disconnected", () => {
            disconnected = true;
          });
        await access(join(folder, "finance.db"));
        await writeFile(join(folder, "backups", "sentinel"), "synthetic");
        await visit(page, origin, () => controller.abort());
      });
    } finally {
      expect(disconnected).toBe(true);
      expect(folder).toBeTruthy();
      await expect(access(folder)).rejects.toMatchObject({ code: "ENOENT" });
      await expect(fetch(origin)).rejects.toThrow();
      expect(await readFile(sentinel, "utf8")).toBe("synthetic");
    }
  } finally {
    if (data === undefined) {
      delete process.env.DATA_DIR;
    } else {
      process.env.DATA_DIR = data;
    }
    if (profile === undefined) {
      delete process.env.FINANCE_PROFILE;
    } else {
      process.env.FINANCE_PROFILE = profile;
    }
    await rm(outside, { recursive: true });
  }
}

/** Check the visible entry point and the state served by this session's database. */
async function expectBlankWelcome(page: Page, origin: string) {
  await openWelcome(page, origin);
  await expect(page.getByRole("heading", { name: "Welcome to FiscalFreak" })).toBeVisible();
  await expect(page).toHaveTitle(/Sandbox.*Fictional data only/);
  const state: OnboardingState = await page.evaluate(() =>
    fetch("/api/onboarding").then((response) => response.json()),
  );
  expect(state).toEqual({ state: "pristine", revision: 0, page: "household", draft: null });
}

test("closing the browser discards the draft and relaunching starts at a blank welcome", async () => {
  await checkSession(async (page, origin) => {
    await expectBlankWelcome(page, origin);
    const draft: DraftUpdate = {
      revision: 0,
      page: "household",
      draft: {
        household: { name: "Maple House", firstMonth: "2027-03", cycleDay: "" },
        accounts: [],
      },
    };
    const saved = await page.request.put(`${origin}/api/onboarding/draft`, {
      headers: { origin },
      data: draft,
    });
    expect(saved.ok()).toBe(true);
    await page.reload();
    await expect(page).toHaveTitle(/Sandbox.*Fictional data only/);
    await expect(page.getByLabel("Household name")).toHaveValue("Maple House");
    await page.context().browser()?.close();
  });
  await checkSession(async (page, origin) => {
    await expectBlankWelcome(page, origin);
    await page.close();
  });
});

test("interrupting a sandbox closes its browser and server and removes session files", async () => {
  await checkSession(async (page, origin, stop) => {
    await expectBlankWelcome(page, origin);
    stop();
  });
});

test("a second page in the sandbox cannot navigate to a different origin", async () => {
  await checkSession(async (page, origin) => {
    await expectBlankWelcome(page, origin);
    const other = await page.context().newPage();
    const differentOrigin = origin.replace("127.0.0.1", "localhost");
    await expect(other.goto(differentOrigin)).rejects.toThrow(/ERR_FAILED/);
    await page.close();
  });
});

test("a failed welcome navigation cleans up the sandbox and reports the startup error", async () => {
  await expect(
    checkSession(async (page, origin) => {
      await page.route("**/*", (route) => route.abort());
      await openWelcome(page, origin);
    }),
  ).rejects.toThrow(/page.goto/);
});
