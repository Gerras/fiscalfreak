import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { contract, openEditor, salary } from "./incomeEditor";

test("a blank section fails on Continue and focuses the first invalid input on Enter", async () => {
  const { user, submit, proceed } = openEditor([]);
  await user.click(proceed);
  expect(await screen.findByText("Add a source.")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Add income source" }));
  const source = screen.getByRole("textbox", { name: "Source" });
  await user.click(source);
  await user.keyboard("{Enter}");
  expect(await screen.findByText("Enter a source name.")).toBeVisible();
  expect(source).toHaveFocus();
  expect(source).toHaveAccessibleDescription("Enter a source name.");
  expect(source).toBeInvalid();
  expect(screen.getByRole("combobox")).toBeInvalid();
  expect(submit).not.toHaveBeenCalled();
});

test("an unfinished amount survives blur and blocks submission until corrected to zero", async () => {
  const { user, submit, proceed } = openEditor();
  const amount = screen.getByRole("textbox", { name: "Take-home pay (CAD)" });
  await user.clear(amount);
  await user.type(amount, "2.");
  await user.tab();
  expect(amount).toHaveValue("2.");
  expect(amount).toHaveAccessibleDescription("Enter a valid amount with up to two decimal places.");
  await user.click(proceed);
  expect(submit).not.toHaveBeenCalled();
  expect(amount).toHaveFocus();
  await user.clear(amount);
  await user.type(amount, "0");
  await user.keyboard("{Enter}");
  expect(amount).toBeValid();
  expect(submit).toHaveBeenCalledWith({ sources: [{ ...salary, amount: 0 }], payday: "" });
});

test("the linked payday is revalidated and cleared when its condition changes", async () => {
  const { user, submit, proceed } = openEditor();
  const known = screen.getByRole("checkbox", { name: "I know the payday" });
  await user.click(known);
  const date = screen.getByRole("textbox", { name: "Payday (YYYY-MM-DD)" });
  await user.type(date, "2027-02-29");
  await user.click(proceed);
  expect(date).toHaveAccessibleDescription("Enter a valid calendar date.");
  expect(submit).not.toHaveBeenCalled();
  await user.click(known);
  expect(date).not.toBeInTheDocument();
  await user.click(proceed);
  expect(submit).toHaveBeenCalledWith({ sources: [{ ...salary, amount: 250000 }], payday: "" });
  await user.click(known);
  expect(screen.getByRole("textbox", { name: "Payday (YYYY-MM-DD)" })).toHaveValue("");
});

test("reordering and removing preserve row identity, links and errors", async () => {
  const { user, submit, proceed } = openEditor([salary, contract]);
  const second = within(screen.getByRole("group", { name: "Income source 2" }));
  const amount = second.getByRole("textbox", { name: "Take-home pay (CAD)" });
  await user.type(amount, ".");
  await user.click(second.getByRole("button", { name: "Move up" }));
  const first = within(screen.getByRole("group", { name: "Income source 1" }));
  expect(first.getByRole("textbox", { name: "Take-home pay (CAD)" })).toBe(amount);
  expect(amount).toBeInvalid();
  expect(first.getByRole("combobox")).toHaveValue("b");
  const moved = within(screen.getByRole("group", { name: "Income source 2" }));
  expect(moved.getByRole("textbox", { name: "Take-home pay (CAD)" })).toBeValid();
  await user.click(moved.getByRole("button", { name: "Move up" }));
  await user.click(screen.getAllByRole("button", { name: "Remove" })[0]);
  expect(screen.getByRole("textbox", { name: "Take-home pay (CAD)" })).toBe(amount);
  expect(amount).toBeInvalid();
  await user.clear(amount);
  await user.type(amount, "0.29");
  await user.click(proceed);
  expect(submit).toHaveBeenCalledWith({ sources: [{ ...contract, amount: 29 }], payday: "" });
});

test("a server error follows its row across a move until the rejected amount changes", async () => {
  const { user, proceed } = openEditor([salary, contract], true);
  await user.click(proceed);
  const amount = screen.getByDisplayValue("2,500.00");
  expect(amount).toHaveAccessibleDescription("Check this amount.");
  await user.click(screen.getAllByRole("button", { name: "Move up" })[1]);
  expect(amount).toHaveAccessibleDescription("Check this amount.");
  expect(screen.getByDisplayValue("50.00")).toBeValid();
  await user.click(screen.getAllByRole("button", { name: "Remove" })[0]);
  expect(amount).toHaveAccessibleDescription("Check this amount.");
  await user.type(amount, "{Backspace}1");
  expect(amount).toBeValid();
  expect(amount).not.toHaveAccessibleDescription();
});

test("a deleted account must be replaced before submission", async () => {
  const { user, submit, proceed } = openEditor([{ ...salary, accountId: "deleted" }]);
  const account = screen.getByRole("combobox");
  expect(account).toHaveDisplayValue("Account unavailable");
  await user.click(proceed);
  expect(account).toHaveAccessibleDescription("Select an account.");
  expect(submit).not.toHaveBeenCalled();
  await user.selectOptions(account, "b");
  await user.click(proceed);
  expect(submit).toHaveBeenCalledWith({
    sources: [{ ...salary, accountId: "b", amount: 250000 }],
    payday: "",
  });
});

test("negative income is rejected but signed zero is normalized", async () => {
  const { user, submit, proceed } = openEditor([{ ...salary, amount: "-1" }]);
  const amount = screen.getByRole("textbox", { name: "Take-home pay (CAD)" });
  await user.click(proceed);
  expect(amount).toHaveAccessibleDescription("Enter a non-negative amount.");
  expect(submit).not.toHaveBeenCalled();
  await user.clear(amount);
  await user.type(amount, "-0");
  await user.click(proceed);
  expect(submit).toHaveBeenCalledWith({ sources: [{ ...salary, amount: 0 }], payday: "" });
});
