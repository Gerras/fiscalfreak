import { chromium, type Page } from "@playwright/test";
import { restrictToServer, withServer } from "./fixtures.ts";

/** Load the real setup screen without interacting with the form. */
export async function openWelcome(page: Page, origin: string) {
  const response = await page.goto(`${origin}/#setup`);
  if (!response?.ok()) {
    throw new Error("Could not load the sandbox welcome page");
  }
}

/** Open an empty household until the browser closes or the launcher receives a stop signal. */
export async function runSandbox(
  signal: AbortSignal,
  headless: boolean,
  visit: (page: Page, origin: string, folder: string) => Promise<void> = openWelcome,
) {
  await withServer("empty", async (origin, folder, stopped) => {
    if (signal.aborted) {
      return;
    }
    const browser = await chromium.launch({
      headless,
      handleSIGINT: false,
      handleSIGTERM: false,
      handleSIGHUP: false,
    });
    const listeners = new AbortController();
    try {
      const context = await browser.newContext({ serviceWorkers: "block", viewport: null });
      await restrictToServer(context, origin);
      const page = await context.newPage();
      await page.addInitScript(() => {
        document.addEventListener("DOMContentLoaded", () => {
          document.title = "Sandbox · Fictional data only · FiscalFreak";
        });
      });
      if (signal.aborted || page.isClosed()) {
        return;
      }
      const closed = new Promise<void>((resolve, reject) => {
        const stop = () => resolve();
        signal.addEventListener("abort", stop, { signal: listeners.signal });
        browser.once("disconnected", stop);
        page.once("close", stop);
        page.once("crash", () => reject(new Error("Sandbox page crashed")));
      });
      await Promise.race([
        closed,
        stopped.then(() => {
          throw new Error("Sandbox server stopped unexpectedly");
        }),
        visit(page, origin, folder).then(() => closed),
      ]);
    } finally {
      listeners.abort();
      await browser.close();
    }
  });
}

/** Keep the interactive launcher outside Playwright test discovery and let cleanup finish. */
async function main() {
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  process.on("SIGHUP", stop);
  try {
    console.log(
      "FiscalFreak onboarding sandbox. Use fictional data only.\n" +
        "Close the sandbox window or press Ctrl+C to discard this temporary household.",
    );
    await runSandbox(controller.signal, false);
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    process.off("SIGHUP", stop);
  }
}

if (import.meta.main) {
  await main();
}
