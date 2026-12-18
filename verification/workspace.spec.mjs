import { expect, test } from "@playwright/test";

async function signIn(page, audience) {
  const workspace = audience === "customer" ? "app" : "provider";
  await page.goto(`/${workspace}/mini-apps/water-can/?fixture=1`);
  await page.getByRole("button", { name: `Sign in as fixture ${audience}` }).click();
}

test("adds a Water Can variant and fulfills the fixture order", async ({ page }) => {
  await signIn(page, "customer");
  await page.getByRole("button", { name: "Add one Water refill · 20 L" }).click();
  await page.getByRole("button", { name: "Open fixture cart" }).click();
  await page.getByRole("button", { name: "Place fixture order" }).click();

  await signIn(page, "provider");
  await page.getByRole("button", { name: "Accept order" }).click();
  await page.getByRole("button", { name: "Complete delivery" }).click();
  await expect(page.getByRole("status")).toContainText("Order status saved: Completed.");
});

test("confirms item deletion and links to platform item coverage", async ({ page }) => {
  await signIn(page, "provider");
  const menu = page.getByRole("region", { name: "Water Can menu management" });
  await expect(menu.getByRole("link", { name: "Item delivery coverage" }))
    .toHaveAttribute("href", "/provider/dashboard/water-can/zonities");
  const remove = menu.getByRole("button", { name: "Delete item Water refill" });
  await remove.click();
  const dialog = page.getByRole("dialog", { name: "Delete Water Can item?" });
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(remove).toBeFocused();
  await expect(menu.getByRole("heading", { name: "Water refill" })).toBeVisible();
  await remove.click();
  await dialog.getByRole("button", { name: "Delete item" }).click();
  await expect(menu.getByText("No Water Can menu items yet.")).toBeVisible();
  await expect(menu.getByRole("button", { name: "Add Water Can item" })).toBeFocused();
  await page.reload();
  await expect(menu.getByText("No Water Can menu items yet.")).toBeVisible();
});
