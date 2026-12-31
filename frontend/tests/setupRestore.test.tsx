import { Blob as NodeBlob, File as NodeFile } from "node:buffer";
import { screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { expect, onTestFinished, test, vi } from "vitest";
import { createOnboardingState } from "./planFixtures";
import { renderPage } from "./render";
import * as RestoreDriver from "./restoreDriver";
import { server } from "./server";

/** Simulate a rejected upload followed by a successful restore and record draft requests. */
async function prepareRestore() {
  // Keep the multipart serializer and uploaded file in the same runtime as Node's fetch.
  const nativeForm = await new Response(new URLSearchParams()).formData();
  vi.stubGlobal("FormData", nativeForm.constructor);
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("File", NodeFile);
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  const saves = vi.fn(() => new HttpResponse(null, { status: 409 }));
  const pristine = createOnboardingState({
    state: "pristine",
    revision: 0,
    page: "household",
    draft: null,
  });
  const uploads: FormData[] = [];
  server.use(
    http.get("/api/onboarding", () => HttpResponse.json(pristine)),
    http.put("/api/onboarding/draft", saves),
    http.put("/api/onboarding/restore", async ({ request }) => {
      uploads.push(await request.formData());
      if (uploads.length === 1) {
        return HttpResponse.json({ detail: "Check the passphrase." }, { status: 400 });
      }
      server.use(
        http.get("/api/onboarding", () => HttpResponse.json({ ...pristine, state: "established" })),
      );
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const { user } = renderPage("/#setup");
  await user.click(await screen.findByRole("button", { name: "Restore backup" }));
  return { user, uploads, saves };
}

test("restore retries a rejected passphrase without saving a draft and opens the dashboard", async () => {
  const { user, uploads, saves } = await prepareRestore();
  const file = new File(["encrypted"], "maple.hfb");
  await user.upload(screen.getByLabelText("Backup file (.hfb)"), file);
  await RestoreDriver.submit(user, "wrong");
  expect(await screen.findByRole("alert")).toHaveTextContent("Check the passphrase.");
  expect(screen.getByLabelText("Backup passphrase")).toHaveValue("");
  expect(uploads[0].get("passphrase")).toBe("wrong");
  expect(uploads[0].get("backup")).toMatchObject({ name: "maple.hfb" });
  await RestoreDriver.submit(user, "correct");
  expect(await screen.findByRole("tabpanel", { name: "Overview" })).toBeVisible();
  expect(uploads[1].get("passphrase")).toBe("correct");
  expect(saves).not.toHaveBeenCalled();
  expect(window.location.href).not.toContain("correct");
  expect(localStorage.getItem("passphrase")).toBeNull();
});
