import { screen } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { server } from "./server";

/** Enter a new dollar value, including the blur that normalizes cents. */
export async function enter(user: UserEvent, name: string, value: string) {
  const field = screen.getByRole("spinbutton", { name });
  await user.clear(field);
  await user.type(field, value);
  await user.tab();
}

/** Record the actual serialized payload and return a new server revision. */
export function recordSave(planner: "monthly" | "savings") {
  const bodies: unknown[] = [];
  server.use(
    http.put(`/api/${planner}`, async ({ request }) => {
      bodies.push(await request.json());
      return HttpResponse.json({ revision: 7 });
    }),
  );
  return bodies;
}

export const save = () => screen.getByRole("button", { name: "Save on PC" });
export const undo = () => screen.getByRole("button", { name: "Undo edits" });
