import { screen, within } from "@testing-library/react";
import { renderPage } from "./render";

/** Start on the requested dashboard tab and open the import dialog. */
export async function open(path = "/") {
  return openDialog(renderPage(path).user);
}

/** Open the dialog on the current dashboard and interact with its file picker. */
export async function openDialog(user: ReturnType<typeof renderPage>["user"]) {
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
