import { screen } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";

/** Submit the selected backup with the supplied passphrase. */
export async function submit(user: UserEvent, passphrase: string) {
  await user.type(screen.getByLabelText("Backup passphrase"), passphrase);
  await user.click(screen.getByRole("button", { name: "Restore backup" }));
}
