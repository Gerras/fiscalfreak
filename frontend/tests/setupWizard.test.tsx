import { screen, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { expect, test } from "vitest";
import type { DraftUpdate, OnboardingState } from "../src/api/generated";
import { renderPage } from "./render";
import { server } from "./server";

const household = { name: "Cedar", firstMonth: "2027-03", cycleDay: "" };

/** Give each journey a private, revisioned draft at the HTTP boundary. */
function setup(
  state: OnboardingState = {
    state: "pristine",
    revision: 0,
    page: "household",
    draft: null,
  },
) {
  const saves: DraftUpdate[] = [];
  server.use(
    http.get("/api/onboarding", () => HttpResponse.json(state)),
    http.put("/api/onboarding/draft", async ({ request }) => {
      const body = (await request.json()) as DraftUpdate;
      saves.push(body);
      if (body.revision !== state.revision) {
        return HttpResponse.json({ detail: "Conflict" }, { status: 409 });
      }
      state = { ...body, state: "draft", revision: body.revision + 1 };
      return HttpResponse.json(state);
    }),
  );
  return saves;
}

/** Open a saved account section without introducing fictional accounts. */
function accounts() {
  return setup({
    state: "draft",
    revision: 1,
    page: "accounts",
    draft: { household, accounts: [] },
  });
}

test("welcome, untouched validation and Enter advance only after a valid save", async () => {
  const saves = setup();
  const { user } = renderPage("/#setup");
  await user.click(await screen.findByRole("button", { name: "Set up my household" }));
  const month = await screen.findByLabelText(/First planning month/);
  expect(screen.getByText("Not saved yet")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Continue" }));
  expect(month).toHaveFocus();
  expect(month).toBeInvalid();
  await user.type(month, "2027-03");
  await user.selectOptions(screen.getByLabelText(/How should we group spending/), "custom");
  const day = screen.getByLabelText(/Cycle end day/);
  await user.type(day, "29{Enter}");
  expect(day).toHaveFocus();
  expect(saves).toHaveLength(0);
  await user.clear(day);
  await user.type(day, "17{Enter}");
  expect(await screen.findByRole("button", { name: "Add account" })).toBeVisible();
  expect(saves[0]).toMatchObject({
    page: "accounts",
    revision: 0,
    draft: { household: { firstMonth: "2027-03", cycleDay: "17" } },
  });
});

test("save an incomplete decimal, exit and resume with the same account identity", async () => {
  const saves = accounts();
  const { user } = renderPage("/#setup");
  await user.click(await screen.findByRole("button", { name: "Add account" }));
  const balance = screen.getByLabelText(/Opening balance/);
  await user.type(balance, "2.");
  await user.tab();
  expect(balance).toBeInvalid();
  expect(screen.getByText("Unsaved edits")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Save and exit" }));
  const resume = await screen.findByRole("button", { name: "Resume setup" });
  expect(screen.queryByRole("button", { name: "Restore backup" })).not.toBeInTheDocument();
  expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  await user.click(resume);
  expect(await screen.findByLabelText(/Opening balance/)).toHaveValue("2.");
  await user.click(screen.getByRole("button", { name: "Back" }));
  expect(await screen.findByLabelText("Household name")).toHaveValue("Cedar");
  expect(saves[1].draft.accounts).toEqual(saves[0].draft.accounts);
});

test("account rows keep their identity, clear obsolete fields and accept explicit zero", async () => {
  const saves = accounts();
  const { user } = renderPage("/#setup");
  const add = await screen.findByRole("button", { name: "Add account" });
  const proceed = screen.getByRole("button", { name: "Continue" });
  await user.click(proceed);
  expect(await screen.findByText(/Include at least one account/)).toBeVisible();
  await user.click(add);
  await user.type(screen.getByLabelText("Account name"), "Wallet");
  await user.selectOptions(screen.getByLabelText("Account type"), "cash");
  await user.type(screen.getByLabelText(/Opening balance/), "0");
  await user.type(screen.getByLabelText(/Balance date/), "2027-03-10");
  await user.click(add);
  const card = within(screen.getByRole("group", { name: "Account 2" }));
  await user.type(card.getByLabelText("Account name"), "Visa");
  await user.type(card.getByLabelText(/Opening balance/), "2.");
  await user.selectOptions(card.getByLabelText("Account type"), "card");
  await user.type(card.getByLabelText(/Due day/), "17");
  await user.click(card.getByRole("button", { name: "Move up" }));
  await user.click(proceed);
  expect(await screen.findByRole("heading", { name: "Income" })).toBeVisible();
  const [visa, cash] = saves[0].draft.accounts;
  expect(visa).toMatchObject({ name: "Visa", dueDay: "17", spending: false, balance: "" });
  expect(cash).toMatchObject({ name: "Wallet", balance: "0", spending: true });
  expect(visa.id).not.toEqual(cash.id);
  await user.click(screen.getByRole("button", { name: "Back" }));
  await user.click((await screen.findAllByRole("button", { name: "Remove" }))[0]);
  await user.click(screen.getByRole("button", { name: "Continue" }));
  expect(await screen.findByRole("heading", { name: "Income" })).toBeVisible();
  expect(saves[2].draft.accounts).toEqual([cash]);
});

test("a failed save leaves newer edits in place for retry", async () => {
  const saves = setup();
  const { user } = renderPage("/#setup");
  await user.click(await screen.findByRole("button", { name: "Set up my household" }));
  const month = await screen.findByLabelText(/First planning month/);
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.put(
      "/api/onboarding/draft",
      async () => {
        await promise;
        return HttpResponse.json({ detail: "Busy" }, { status: 503 });
      },
      { once: true },
    ),
  );
  await user.type(month, "2027-03{Enter}");
  expect(await screen.findByText("Saving…")).toBeVisible();
  await user.clear(month);
  await user.type(month, "2027-04");
  release();
  expect(await screen.findByText(/Could not save your draft/)).toBeVisible();
  expect(month).toHaveValue("2027-04");
  await user.click(screen.getByRole("button", { name: "Continue" }));
  expect(await screen.findByRole("button", { name: "Add account" })).toBeVisible();
  expect(saves[0]).toMatchObject({ revision: 0, draft: { household: { firstMonth: "2027-04" } } });
});

test("a delayed response preserves newer edits and retries use its revision", async () => {
  setup();
  const { user } = renderPage("/#setup");
  await user.click(await screen.findByRole("button", { name: "Set up my household" }));
  const month = await screen.findByLabelText(/First planning month/);
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.put("/api/onboarding/draft", async ({ request }) => {
      const body = (await request.json()) as DraftUpdate;
      await wait;
      return HttpResponse.json({ ...body, state: "draft", revision: 1 } satisfies OnboardingState);
    }),
  );
  await user.type(month, "2027-03{Enter}");
  expect(await screen.findByText("Saving…")).toBeVisible();
  await user.clear(month);
  await user.type(month, "2027-04");
  release();
  expect(await screen.findByText("Unsaved edits")).toBeVisible();
  expect(month).toHaveValue("2027-04");
  const saves = setup();
  await user.click(screen.getByRole("button", { name: "Continue" }));
  expect(await screen.findByText(/Another tab changed/)).toBeVisible();
  expect(month).toHaveValue("2027-04");
  expect(saves[0]).toMatchObject({ revision: 1, draft: { household: { firstMonth: "2027-04" } } });
});
