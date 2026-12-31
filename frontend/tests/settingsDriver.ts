import { screen } from "@testing-library/react";
import type { SettingsPlan } from "../src/api/generated";
import { renderPage } from "./render";
import { createSettingsPlan, installSettings } from "./settingsFixtures";

/** Locate an action in the active Settings panel. */
export function button(name: string) {
  return screen.getByRole("button", { name });
}

/** Start on Settings with an isolated saved plan and capture revisioned writes. */
export function open(plan: SettingsPlan = createSettingsPlan(), currentRevision = plan.revision) {
  const saves = installSettings(plan, currentRevision);
  const { user } = renderPage("/#settings");

  /** Open a section from the list and wait for the editor. */
  async function edit(title: string) {
    await user.click(await screen.findByRole("button", { name: `Edit ${title}` }));
    await screen.findByRole("button", { name: "Save changes" });
  }

  return { user, saves, edit };
}
