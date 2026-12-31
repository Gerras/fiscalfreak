import { screen, within } from "@testing-library/react";
import { renderPage } from "./render";

/** Open the import dialog from a live household and use its native picker. */
export async function open(path = "/") {
  const { user } = renderPage(path);
  const trigger = await screen.findByRole("button", { name: "Import files" });
  await user.click(trigger);
  const dialog = within(await screen.findByRole("dialog", { name: "Import files" }));
  return {
    user,
    trigger,
    dialog,
    /** Select a batch or append it to the current selection. */
    choose: async (files: File[]) => {
      await user.upload(dialog.getByLabelText(/Browse files|Add files/), files);
    },
  };
}
