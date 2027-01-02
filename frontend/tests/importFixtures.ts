import { Blob as NodeBlob, File as NodeFile } from "node:buffer";
import { HttpResponse, http } from "msw";
import { vi } from "vitest";
import type { ImportFile, ImportPreview, ImportResult } from "../src/api/generated";
import { review } from "./fixtures";
import { server } from "./server";

/** Supply a recognized CSV with a fictional account and observed dates. */
export function createImportFile(overrides: Partial<ImportFile> = {}): ImportFile {
  return {
    name: "bank.csv",
    accounts: ["Everyday •••• 5678"],
    status: "ready",
    rows: 2,
    start: "2026-01-05",
    end: "2026-01-10",
    explicit: false,
    error: null,
    ...overrides,
  };
}

/** Issue a new approval token with each preview. */
export function createImportPreview(overrides: Partial<ImportPreview> = {}): ImportPreview {
  return { token: "first", files: [createImportFile()], ...overrides };
}

/** Return the current review count alongside the processed file counts. */
export function createImportResult(overrides: Partial<ImportResult> = {}): ImportResult {
  return { imported: 1, skipped: 0, review: 2, ...overrides };
}

/** Use Node's native multipart support for this suite. */
export async function installMultipart() {
  // Node's fetch and its multipart encoder must share the same Blob and File constructors.
  const nativeForm = await new Response(new URLSearchParams()).formData();
  vi.stubGlobal("FormData", nativeForm.constructor);
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("File", NodeFile);
}

/** Record the files and token sent through the generated multipart client. */
export function installImports(...previews: ImportPreview[]) {
  const selections: FormData[] = [];
  const commits: FormData[] = [];
  server.use(
    http.post("/api/imports/preview", async ({ request }) => {
      selections.push(await request.formData());
      return HttpResponse.json(previews[selections.length - 1] ?? createImportPreview());
    }),
    http.post("/api/imports/commit", async ({ request }) => {
      commits.push(await request.formData());
      return HttpResponse.json(createImportResult());
    }),
  );
  return { selections, commits };
}

/** Serve two pages in each queue so imports can exercise pagination and queue selection. */
export function installReviewPages() {
  server.use(
    http.get("/api/review", ({ request }) => {
      const params = new URL(request.url).searchParams;
      const page = Number(params.get("page"));
      const description = params.get("queue") === "pending" ? "Pending charge" : "Posted charge";
      return HttpResponse.json({
        ...review,
        page,
        total_count: 26,
        total_pages: 2,
        attention_count: 26,
        pending_count: 26,
        items: Array.from({ length: page === 1 ? 25 : 1 }, (_, i) => ({
          ...review.items[0],
          id: String(i),
          description,
        })),
      });
    }),
  );
}
