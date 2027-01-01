import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { type BrowserContext, test as base } from "@playwright/test";

const python = resolve(
  process.platform === "win32" ? "../.venv/Scripts/python.exe" : "../.venv/bin/python",
);
const startupMs = 15_000;
const shutdownMs = 5_000;
const cleanupRetries = 3;

/** Choose a fictional household, a completed legacy import or an untouched database. */
type Mode = "seeded" | "imports" | "legacy" | "empty";

/** Keep the server alive for the callback and wait for its handles to close before cleanup. */
export async function withServer(
  mode: Mode,
  use: (origin: string, folder: string, stopped: Promise<number | null>) => Promise<void>,
) {
  const folder = await mkdtemp(join(tmpdir(), "fiscalfreak-e2e-"));
  try {
    const child = spawn(python, ["-I", "-B", "e2e/server.py", folder, mode], {
      stdio: ["pipe", "pipe", "inherit"],
      // Let the launcher handle Ctrl+C and stop Python through its stdin pipe.
      detached: true,
      windowsHide: true,
    });
    const lines = createInterface({ input: child.stdout });
    const closed = new Promise<number | null>((resolve) => child.once("close", resolve));
    let code: number | null;
    try {
      const [port] = await Promise.race([
        once(lines, "line", { signal: AbortSignal.timeout(startupMs) }),
        once(child, "error").then(([error]) => {
          throw error;
        }),
        closed.then(() => {
          throw new Error("E2E server exited before startup");
        }),
      ]);
      if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
        throw new Error("Invalid E2E server port");
      }
      await use(`http://127.0.0.1:${port}`, folder, closed);
    } finally {
      lines.close();
      child.stdin.destroy();
      const stop = setTimeout(() => child.kill(), shutdownMs);
      code = await closed;
      clearTimeout(stop);
    }
    if (code !== 0) {
      throw new Error(`E2E server ended with status ${code}`);
    }
  } finally {
    await rm(folder, { recursive: true, maxRetries: cleanupRetries });
  }
}

/** Apply the same network boundary to the test page and any fresh contexts. */
export async function restrictToServer(context: BrowserContext, serverOrigin: string) {
  await context.route("**/*", (route) => {
    if (new URL(route.request().url()).origin !== serverOrigin) {
      return route.abort();
    }
    return route.continue();
  });
}

/** Run a fresh private application server per test and never reuse a running dashboard. */
export const test = base.extend<{ mode: Mode; serverOrigin: string }>({
  mode: ["seeded", { option: true }],
  serverOrigin: [
    async ({ browserName, mode }, use) => {
      if (browserName !== "chromium") {
        throw new Error("E2E tests require isolated Chromium");
      }
      await withServer(mode, use);
    },
    { scope: "test" },
  ],
  baseURL: async ({ serverOrigin }, use) => {
    await use(serverOrigin);
  },
  context: async ({ context, serverOrigin }, use) => {
    await restrictToServer(context, serverOrigin);
    await use(context);
  },
});

export { expect } from "@playwright/test";
