import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, expect, vi } from "vitest";
import { client } from "../src/api/generated/client.gen";
import { server } from "./server";

// Allow parallel jsdom workers time to mount the whole dashboard on slower machines.
const asyncTimeoutMs = 3000;
configure({ asyncUtilTimeout: asyncTimeoutMs });

const unexpected: string[] = [];
beforeAll(() => {
  client.setConfig({ baseUrl: window.location.origin });
  server.listen({
    onUnhandledFrame({ frame, defaults }) {
      unexpected.push(String(frame));
      defaults.error();
    },
  });
  // jsdom has no layout engine. Real layout and browser navigation run in Playwright.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", (media: string) =>
    Object.assign(new EventTarget(), { matches: false, media }),
  );
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  vi.restoreAllMocks();
  vi.useRealTimers();
  history.replaceState(null, "", "/");
  localStorage.clear();
  expect(unexpected.splice(0), "Unexpected network requests").toEqual([]);
});
afterAll(() => {
  server.close();
  vi.unstubAllGlobals();
});
