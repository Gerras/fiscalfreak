import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { test as base } from "@playwright/test";

const python = resolve(
  process.platform === "win32" ? "../.venv/Scripts/python.exe" : "../.venv/bin/python",
);
const startupMs = 15_000;
const shutdownMs = 5_000;
const cleanupRetries = 3;

/** Run a fresh private application server per test and never reuse a running dashboard. */
export const test = base.extend<{ serverOrigin: string }>({
  serverOrigin: [
    async ({ browserName }, use) => {
      if (browserName !== "chromium") {
        throw new Error("E2E tests require isolated Chromium");
      }
      const folder = await mkdtemp(join(tmpdir(), "fiscalfreak-e2e-"));
      const child = spawn(python, ["-I", "-B", "e2e/server.py", folder], {
        stdio: ["pipe", "pipe", "inherit"],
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
        await use(`http://127.0.0.1:${port}`);
      } finally {
        lines.close();
        child.stdin.destroy();
        const stop = setTimeout(() => child.kill(), shutdownMs);
        code = await closed;
        clearTimeout(stop);
        await rm(folder, { recursive: true, maxRetries: cleanupRetries });
      }
      if (code !== 0) {
        throw new Error(`E2E server ended with status ${code}`);
      }
    },
    { scope: "test" },
  ],
  baseURL: async ({ serverOrigin }, use) => {
    await use(serverOrigin);
  },
  context: async ({ context, serverOrigin }, use) => {
    await context.route("**/*", (route) => {
      if (new URL(route.request().url()).origin !== serverOrigin) {
        return route.abort();
      }
      return route.continue();
    });
    await use(context);
  },
});

export { expect } from "@playwright/test";
