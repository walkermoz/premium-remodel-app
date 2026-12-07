import { expect, test } from "@playwright/test";
import { demoWorkspace } from "../lib/demo";

test("an administrator confirms a project name before removing its workspace items", async ({
  page,
}) => {
  const sample = demoWorkspace();
  const project = sample.projects[0];
  await page.addInitScript((data) => {
    localStorage.setItem("premium-remodel-sample-v1", JSON.stringify(data));
  }, sample);
  await page.goto(`/demo?view=Projects&project=${project.id}`);
  await page.getByRole("button", { name: "Delete project" }).click();
  const dialog = page.getByRole("dialog", { name: `Delete ${project.name}?` });
  await expect(dialog).toContainText(
    "tasks, scope, notes, activity, and files",
  );
  const confirm = dialog.getByRole("button", { name: "Delete project" });
  await expect(confirm).toBeDisabled();
  await dialog
    .getByRole("textbox", { name: "Type the project name to confirm" })
    .fill(project.name);
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(page).toHaveURL(/view=Projects(?!.*project=)/);
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("premium-remodel-sample-v1")!),
  );
  expect(
    saved.projects.some((item: { id: string }) => item.id === project.id),
  ).toBe(false);
  for (const key of [
    "tasks",
    "scope",
    "comments",
    "attachments",
    "activities",
  ]) {
    expect(
      saved[key].some(
        (item: { projectId: string }) => item.projectId === project.id,
      ),
    ).toBe(false);
  }
});
