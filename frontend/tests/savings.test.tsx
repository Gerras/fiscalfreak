import { screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { expect, test } from "vitest";
import { Savings } from "../src/pages/Savings";
import { savings } from "./fixtures";
import { enter, recordSave, save, undo } from "./planners";
import { renderPage } from "./render";
import { server } from "./server";

/** Wait for the saved plan to load before editing. */
async function openSavings() {
  const { user } = renderPage("/#savings", <Savings />);
  await screen.findByRole("heading", { name: "Savings" });
  return user;
}

test("only named allocations can be saved and the request sends cents and the revision", async () => {
  const bodies = recordSave("savings");
  const user = await openSavings();
  await user.click(screen.getByRole("button", { name: "Add category" }));
  expect(save()).toBeDisabled();
  await user.keyboard("Bicycle");
  await enter(user, "Bicycle amount", "75.25");
  expect(screen.getByText("$599.75")).toBeVisible();
  await user.click(save());
  expect(await screen.findByText("Saved on PC")).toBeVisible();
  expect(bodies).toEqual([
    {
      revision: 2,
      plan: {
        accounts: savings.plan.accounts,
        allocations: [...savings.plan.allocations, { name: "Bicycle", amount: 7525 }],
      },
    },
  ]);
  expect(save()).toBeDisabled();
});

test("removing an allocation and undoing restores the balance and row", async () => {
  const user = await openSavings();
  await user.click(screen.getByRole("button", { name: "Remove Trip" }));
  expect(screen.queryByDisplayValue("Trip")).toBeNull();
  expect(screen.getAllByText("$800.00")).toHaveLength(2);
  await user.click(undo());
  expect(screen.getByDisplayValue("Trip")).toBeVisible();
  expect(screen.getByText("$675.00")).toBeVisible();
  expect(save()).toBeDisabled();
});

test("a lower balance shows how much has been overallocated", async () => {
  const user = await openSavings();
  await enter(user, "Wallet amount", "100");
  expect(screen.getByText("Overallocated")).toBeVisible();
  expect(screen.getByText("-$25.00")).toBeVisible();
});

test("a second save uses the revision from the first save", async () => {
  const bodies = recordSave("savings");
  const user = await openSavings();
  for (const value of ["500", "600"]) {
    await enter(user, "Wallet amount", value);
    await user.click(save());
    await screen.findByText("Saved on PC");
  }
  expect(bodies).toMatchObject([
    { revision: 2 },
    { revision: 7, plan: { accounts: [{ amount: 60000 }] } },
  ]);
});

test("a stale revision preserves the unsaved draft and explains the conflict", async () => {
  server.use(
    http.put("/api/savings", () =>
      HttpResponse.json({ detail: "saved in another tab" }, { status: 409 }),
    ),
  );
  const user = await openSavings();
  await enter(user, "Trip amount", "55");
  await user.click(save());
  expect(await screen.findByRole("alert")).toHaveTextContent("Another tab saved changes");
  expect(screen.getByLabelText("Trip amount")).toHaveValue(55);
  expect(undo()).toBeEnabled();
});

test("adding an account increases both savings and the unallocated balance", async () => {
  const user = await openSavings();
  await user.click(screen.getByRole("button", { name: "Add account" }));
  await user.keyboard("Piggy bank");
  await enter(user, "Piggy bank amount", "20");
  expect(screen.getByText("$820.00")).toBeVisible();
  expect(screen.getByText("$695.00")).toBeVisible();
});
