import { expect, test } from "@playwright/test";

const customerApp = "/app/mini-apps/water-can/";

async function signIn(page, audience) {
  const workspace = audience === "customer" ? "app" : "provider";
  await page.goto(`/${workspace}/mini-apps/water-can/`);
  await page.getByRole("button", { name: `Sign in as fixture ${audience}` }).click();
}

test("orders Water Can variants from the page cart action and fulfills the fixture order", async ({ page }, testInfo) => {
  await signIn(page, "customer");
  await expect(page.getByRole("heading", { name: "Southside Water Supply" })).toBeVisible();
  const menu = page.getByRole("region", { name: "Water Can menu" });
  await expect(menu.getByRole("heading", { level: 3 })).toHaveText([
    "Water refill · 5 L", "Water refill · 10 L", "Water refill · 15 L", "Water refill · 20 L",
    "New water can · 20 L", "Water can with tap · 10 L"
  ]);
  const addRefill = menu.getByRole("button", { name: "Add one Water refill · 10 L" });
  const removeRefill = menu.getByRole("button", { name: "Remove one Water refill · 10 L" });
  const refillQuantity = menu.getByRole("status", { name: "Quantity in cart for Water refill · 10 L" });
  const viewCart = page.getByRole("button", { name: /^View cart/ });
  await expect(addRefill).toHaveText("+");
  await expect(removeRefill).toHaveText("−");
  await expect(removeRefill).toBeDisabled();
  await expect(viewCart).toHaveCount(0);
  await addRefill.click();
  await expect(refillQuantity).toHaveText("1");
  await expect(viewCart).toHaveText("View cart (1)");
  await expect(viewCart).toBeInViewport({ ratio: 1 });
  await removeRefill.click();
  await expect(refillQuantity).toHaveText("0");
  await expect(removeRefill).toBeDisabled();
  await expect(viewCart).toHaveCount(0);
  await addRefill.click();
  await menu.getByRole("button", { name: "Add one New water can · 20 L" }).click();
  const quantities = menu.getByRole("status", { name: /Quantity in cart/ });
  await page.goto(`${customerApp}?zone_id=fixture-market-court`);
  await expect(quantities.filter({ hasText: /^0$/ })).toHaveCount(6);
  await page.getByRole("button", { name: "Add one Water refill · 5 L" }).click();
  await expect(quantities.filter({ hasText: /^1$/ })).toHaveCount(1);
  await page.goto(customerApp);
  await expect(quantities.filter({ hasText: /^1$/ })).toHaveCount(2);
  for (const viewport of [{ width: 320, height: 760 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    await menu.getByRole("heading", { name: "New water can · 20 L" }).scrollIntoViewIfNeeded();
    await expect(viewCart).toHaveText("View cart (2)");
    await expect(viewCart).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath(`water-can-cart-action-${viewport.width}.png`) });
  }
  await viewCart.click();
  await expect(page.getByRole("heading", { name: "Fixture cart" })).toBeFocused();
  await expect(page.getByRole("banner").getByRole("button", { name: "Back to Water Can" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to Explore" })).toHaveCount(0);
  await page.getByRole("button", { name: "Place fixture order" }).click();
  await expect(page.getByRole("button", { name: "Cart", exact: true })).toBeVisible();

  await signIn(page, "provider");
  await expect(page.getByRole("combobox", { name: "Business" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Switch business" })).toHaveCount(0);
  const orders = page.getByRole("region", { name: "Water Can orders" });
  await expect(orders.getByRole("listitem")).toHaveText(["1 × Water refill · 10 L", "1 × New water can · 20 L"]);
  await page.getByRole("button", { name: "Accept order" }).click();
  await page.getByRole("button", { name: "Complete delivery" }).click();
  const delivery = page.getByRole("dialog", { name: "Confirm delivery" });
  const returned = delivery.getByRole("spinbutton", { name: "Empty cans returned" });
  await expect(returned).toHaveValue("2");
  await expect(delivery.getByRole("button", { name: "Same as delivered" })).toHaveCount(0);
  await delivery.getByRole("button", { name: "Increase Water refill · 10 L (1 ordered)" }).click();
  await expect(delivery.getByRole("spinbutton", { name: "Water refill · 10 L (1 ordered)" })).toHaveValue("2");
  await expect(returned).toHaveValue("3");
  await delivery.getByRole("button", { name: "Decrease New water can · 20 L (1 ordered)" }).click();
  await expect(returned).toHaveValue("2");
  await delivery.getByRole("button", { name: "Decrease Empty cans returned" }).click();
  await expect(returned).toHaveValue("1");
  await returned.clear();
  await delivery.getByRole("button", { name: "Confirm delivery" }).click();
  await expect(delivery).toBeVisible();
  await returned.fill("1");
  await delivery.getByRole("spinbutton", { name: "Water refill · 10 L (1 ordered)" }).fill("3");
  await expect(returned).toHaveValue("1");
  await delivery.getByRole("spinbutton", { name: "Water refill · 10 L (1 ordered)" }).fill("2");
  await expect(delivery.getByText("Cans with customer after delivery: 1")).toBeVisible();
  await expect(delivery.getByText("Final delivery charge ₹70.00")).toBeVisible();
  await delivery.getByRole("button", { name: "Confirm delivery" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Order status saved: Completed." })).toBeVisible();
  const history = page.getByRole("combobox", { name: "Order status" });
  await expect(history).toHaveValue("open");
  await expect(orders.getByRole("article")).toHaveCount(0);
  await history.selectOption("fulfilled");
  await expect(orders.getByRole("listitem")).toHaveText([
    "Water refill · 10 L · 2 delivered · ₹35.00 per can",
    "New water can · 20 L · 0 delivered · ₹250.00 per can"
  ]);
  await orders.getByRole("button", { name: "Customer khata" }).click();
  const providerKhata = page.getByRole("dialog", { name: "Customer khata" });
  const statement = dialog => dialog.locator(".khata-money-totals dd").allTextContents();
  await expect.poll(() => statement(providerKhata)).toEqual(["2", "₹0.00", "₹70.00", "₹0.00", "₹70.00"]);
  const customerStatement = dialog => dialog.locator("section.panel:has(.khata-money-totals)");
  await expect(customerStatement(providerKhata).locator(".khata-can-totals dd")).toHaveText(["0", "2", "1", "1"]);
  const canBalance = dialog => dialog.locator("dt").filter({ hasText: "Cans with customer" }).locator("+ dd");
  await expect(canBalance(providerKhata)).toHaveText("1");
  await providerKhata.getByRole("spinbutton", { name: "Empty cans returned" }).fill("1");
  await providerKhata.getByRole("button", { name: "Record return" }).click();
  await expect(canBalance(providerKhata)).toHaveText("0");
  const payment = providerKhata.getByRole("spinbutton", { name: "Payment amount (INR)" });
  await payment.press("ArrowUp");
  await expect(payment).toHaveValue("1");
  await payment.press("ArrowUp");
  await expect(payment).toHaveValue("2");
  await payment.press("ArrowDown");
  await expect(payment).toHaveValue("1");
  const recordPayment = providerKhata.getByRole("button", { name: "Record payment" });
  await payment.fill("70.01");
  await recordPayment.click();
  await expect(providerKhata.getByText("The payment cannot exceed the balance due.")).toBeVisible();
  await payment.fill("10.251");
  await recordPayment.click();
  await expect(providerKhata.getByText("Enter a valid payment amount.")).toBeVisible();
  await payment.fill("10.25");
  await providerKhata.getByRole("textbox", { name: "Payment reference (optional)" }).fill("UPI test");
  await recordPayment.click();
  await expect.poll(() => statement(providerKhata)).toEqual(["2", "₹0.00", "₹70.00", "₹10.25", "₹59.75"]);

  await signIn(page, "customer");
  await page.getByRole("button", { name: "My khata" }).click();
  const customerKhata = page.getByRole("dialog", { name: "My khata" });
  await expect.poll(() => statement(customerKhata)).toEqual(["2", "₹0.00", "₹70.00", "₹10.25", "₹59.75"]);
  await expect(customerStatement(customerKhata).locator(".khata-can-totals dd")).toHaveText(["0", "2", "2", "0"]);
  await expect(canBalance(customerKhata)).toHaveText("0");
  await expect(customerKhata.getByRole("button", { name: "Record return" })).toHaveCount(0);
  await expect(customerKhata.getByRole("button", { name: "Record payment" })).toHaveCount(0);
  await expect(customerKhata.getByRole("button", { name: "Show month" })).toHaveCount(0);
  const month = customerKhata.getByRole("combobox", { name: "Month" });
  const year = customerKhata.getByRole("spinbutton", { name: "Year" });
  const pastYear = String(Number(await year.inputValue()) - 1);
  await year.fill(pastYear);
  await year.press("Tab");
  await expect(customerKhata.getByText("No Water Can khata activity for this period.")).toBeVisible();
  const pastMonth = await month.inputValue() === "01" ? "02" : "01";
  await month.selectOption(pastMonth);
  await expect(customerKhata.getByRole("heading", { name: `${pastMonth === "01" ? "January" : "February"} ${pastYear}` })).toBeVisible();
});

test("Water Can returns to the originating offering and keeps the cart", async ({ page }, testInfo) => {
  const directory = "/app/offerings?zone_id=fixture-market-court";
  await page.route("**/app/offerings?zone_id=fixture-market-court", route => route.fulfill({
    contentType: "text/html",
    body: `<a href="${customerApp}?zone_id=fixture-market-court">Water Can</a>`
  }));
  await signIn(page, "customer");
  await page.goto(directory);
  await page.getByRole("link", { name: "Water Can" }).click();
  await page.getByRole("button", { name: "Add one Water refill · 10 L" }).click();
  const quantity = page.getByRole("status", { name: "Quantity in cart for Water refill · 10 L" });
  await expect(quantity).toHaveText("1");
  const back = page.getByRole("link", { name: "Back to Explore" });
  await back.focus();
  for (const viewport of [{ width: 320, height: 760 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    await expect(back).toBeInViewport({ ratio: 1 });
    await expect(back).toHaveCSS("min-inline-size", "44px");
    await page.screenshot({ path: testInfo.outputPath(`water-can-back-${viewport.width}.png`) });
  }
  await back.press("Enter");
  await expect(page).toHaveURL(directory);
  await page.getByRole("link", { name: "Water Can" }).click();
  await expect(quantity).toHaveText("1");
});

test("shows a Zonity rate and signed customer adjustment in the menu and cart", async ({ page }) => {
  await signIn(page, "provider");
  await page.getByRole("button", { name: "Zonity price for Water refill · 20 L", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("searchbox")).toHaveCount(0);
  await expect(dialog.getByRole("group", { name: "Nearby Zonities" }).getByRole("button")).toHaveText([
    "Lakeview Residency, HSR Layout0.9 km", "Market Court, Haralur2.8 km"
  ]);
  await dialog.getByRole("button", { name: /Lakeview Residency/ }).click();
  await expect(dialog.getByText(/Supplier default is ₹50.00/)).toBeVisible();
  const price = dialog.getByRole("spinbutton", { name: "Price per can (INR)" });
  await price.fill("53.25");
  await dialog.getByRole("button", { name: "Increase Price per can (INR)" }).click();
  await expect(price).toHaveValue("54.25");
  await price.press("ArrowDown");
  await expect(price).toHaveValue("53.25");
  await price.fill("54");
  await dialog.getByRole("button", { name: "Save rate" }).click();
  await expect(dialog).toHaveCount(0);

  await signIn(page, "customer");
  const card = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Water refill · 20 L", exact: true }) });
  await expect(card.getByText("₹54.00", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "Add one Water refill · 20 L" }).click();
  await page.getByRole("button", { name: "Cart (1)", exact: true }).click();
  await expect(page.getByText("Total ₹54.00", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Place fixture order" }).click();
  await expect(page.getByText(/Fixture order placed/)).toBeVisible();

  await page.goto(customerApp);
  await expect(card.getByText("₹54.00", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "Add one Water refill · 20 L" }).click();
  await expect(page.getByRole("button", { name: "Cart (1)", exact: true })).toBeVisible();
  const provider = await page.context().newPage();
  await signIn(provider, "provider");
  async function openCustomerRate(screen) {
    await screen.getByRole("button", { name: "Customer pricing", exact: true }).click();
    const pricing = screen.getByRole("dialog", { name: "Customer pricing" });
    await expect(pricing.getByRole("searchbox")).toHaveCount(0);
    await pricing.getByRole("combobox", { name: "Customer", exact: true }).selectOption({ index: 1 });
    return pricing;
  }
  const firstOrder = provider.getByRole("region", { name: "Water Can orders" }).getByRole("article");
  await expect(firstOrder.getByText("Submitted")).toBeVisible();
  await expect(firstOrder.getByRole("button", { name: "Acknowledge", exact: true })).toHaveCount(0);
  await firstOrder.getByRole("button", { name: "Customer adjustment" }).click();
  const providerDialog = provider.getByRole("dialog", { name: "Customer adjustment" });
  await expect(providerDialog.getByRole("combobox")).toHaveCount(0);
  await providerDialog.getByRole("spinbutton", { name: "Adjustment per can (INR)" }).fill("5");
  await providerDialog.getByRole("button", { name: "Save rate" }).click();
  await expect(providerDialog).toHaveCount(0);
  const menuStatus = screen => screen.getByRole("region", { name: "Water Can menu management" })
    .getByRole("status").filter({ hasText: /\S/ });
  await expect(menuStatus(provider)).toHaveCount(0);
  await expect(provider.getByRole("region", { name: "Water Can orders" }).getByText("₹59.00", { exact: true })).toBeVisible();
  await expect(firstOrder.getByRole("button", { name: "Customer adjustment" })).toBeFocused();

  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(card.getByText("₹59.00", { exact: true })).toBeVisible();
  await expect(card.getByText("₹54.00 base + ₹5.00 customer adjustment per can")).toBeVisible();
  await expect(card.getByRole("status", { name: "Quantity in cart for Water refill · 20 L" })).toHaveText("1");
  await page.getByRole("button", { name: "Cart (1)", exact: true }).click();
  await expect(page.getByText("Total ₹59.00", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Place fixture order" }).click();
  await expect(page.getByText(/Fixture order placed/)).toBeVisible();

  await signIn(page, "customer");
  await page.goto(`${customerApp}?zone_id=fixture-market-court`);
  await expect(card.getByText("₹55.00", { exact: true })).toBeVisible();

  await signIn(page, "provider");
  const orders = page.getByRole("region", { name: "Water Can orders" });
  const adjustedReference = await orders.getByRole("article").first().getByRole("heading").textContent();
  const adjustedOrder = orders.getByRole("article").filter({ has: page.getByRole("heading", { name: adjustedReference, exact: true }) });
  await expect(orders.getByText("₹59.00", { exact: true })).toHaveCount(2);
  await openCustomerRate(page);
  const amount = dialog.getByRole("spinbutton", { name: "Adjustment per can (INR)" });
  await expect(amount).toHaveValue("5");
  await amount.press("ArrowUp");
  await expect(amount).toHaveValue("6");
  await amount.fill("-5.25");
  await amount.press("ArrowDown");
  await expect(amount).toHaveValue("-6.25");
  await amount.fill("-5");
  await dialog.getByRole("button", { name: "Save rate" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(menuStatus(page)).toHaveCount(0);
  await expect(orders.getByText("₹49.00", { exact: true })).toHaveCount(2);

  await openCustomerRate(page);
  await expect(amount).toHaveValue("-5");
  await dialog.getByRole("button", { name: "Close" }).click();
  await adjustedOrder.getByRole("button", { name: "Accept order" }).click();
  await adjustedOrder.getByRole("button", { name: "Complete delivery" }).click();
  await dialog.getByRole("spinbutton").first().fill("1");
  await dialog.getByRole("spinbutton", { name: "Empty cans returned" }).fill("0");
  await dialog.getByRole("button", { name: "Confirm delivery" }).click();
  await page.getByRole("combobox", { name: "Order status" }).selectOption("fulfilled");
  await expect(orders.getByText("Water refill · 20 L · 1 delivered · ₹49.00 per can")).toBeVisible();

  await signIn(page, "customer");
  await expect(card.getByText("₹49.00", { exact: true })).toBeVisible();
  await expect(card.getByText("₹54.00 base − ₹5.00 customer adjustment per can")).toBeVisible();
  await page.getByRole("button", { name: "My khata" }).click();
  await expect(dialog.locator(".khata-money-totals dd").last()).toHaveText("₹49.00");

  await signIn(page, "provider");
  await openCustomerRate(page);
  await dialog.getByRole("button", { name: "Remove adjustment" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(menuStatus(page)).toHaveCount(0);
  await expect(orders.getByText("₹54.00", { exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "Order status" }).selectOption("fulfilled");
  await expect(orders.getByText("Delivery charge ₹49.00")).toBeVisible();
  await openCustomerRate(page);
  await expect(amount).toHaveValue("0");
  await expect(dialog.getByRole("button", { name: "Remove adjustment" })).toBeDisabled();

  await signIn(page, "customer");
  await expect(card.getByText("₹54.00", { exact: true })).toBeVisible();
  await expect(card.getByText(/customer adjustment per can/)).toHaveCount(0);
});

test("uses the selected Zonity or defaults to the first resident membership without a picker", async ({ page }) => {
  const visiting = { zone_id: "visiting", name: "Market Court", membership_type: "non_resident" };
  let memberships = [
    { zone_id: "older", name: "Older membership" },
    visiting,
    { zone_id: "home", name: "Lakeview Residency", membership_type: "resident" },
    { zone_id: "second-home", name: "Terrace Commons", membership_type: "resident" }
  ];
  await page.route("**/api/customer/v1/applications/water-can/workspace", route =>
    route.fulfill({ json: { offering_slug: "water-can", fixture: false } }));
  await page.route("**/api/app/v1/onboarding/memberships", route =>
    route.fulfill({ json: { memberships } }));
  await page.route(url => url.pathname === "/api/offering/v1/menus", route =>
    route.fulfill({ json: { menus: [], items: [] } }));
  let lines = [];
  await page.route(url => url.pathname === "/api/offering/v1/cart", route =>
    route.fulfill({ json: { lines } }));

  await signIn(page, "customer");
  const header = page.getByRole("banner");
  const cart = header.getByRole("link", { name: "Cart", exact: true });
  const cartDestination = zone => new RegExp(`/app/cart\\?zone_id=${zone}&source=water-can&checkout_id=[0-9a-f]{32}$`);
  const home = header.getByRole("link", { name: "Dashboard", exact: true });
  await expect(home.locator('img[src$="logo-circle.png"]')).toHaveJSProperty("naturalWidth", 1024);
  await expect.poll(() => home.locator('img[src$="dashboard.svg"]').evaluate(icon => icon.naturalWidth)).toBeGreaterThan(0);
  await expect(cart).toHaveAttribute("href", cartDestination("home"));
  await expect(home).toHaveAttribute("href", "/app");
  await expect(home).toHaveText("Dashboard");
  await expect(cart.getByText("Cart", { exact: true })).toBeVisible();
  await expect(cart.locator("svg")).toBeVisible();
  await expect(cart.locator(".cart-badge")).toBeHidden();
  await expect(page.getByRole("link", { name: /^View cart/ })).toHaveCount(0);
  await expect(page.getByLabel("Delivery Zonity")).toHaveCount(0);
  await expect(page.getByText("Lakeview Residency")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Order activity" })).toHaveCount(0);

  await page.goto(`${customerApp}?zone_id=visiting`);
  await expect(cart).toHaveAttribute("href", cartDestination("visiting"));
  await page.goto(`${customerApp}?zone_id=unknown`);
  await expect(cart).toHaveAttribute("href", cartDestination("home"));

  memberships = [visiting];
  lines = [{ id: "water-refill", quantity: 2 }];
  await page.goto(customerApp);
  await expect(header.getByRole("link", { name: "Cart (2)", exact: true })).toHaveAttribute("href", cartDestination("visiting"));
  const viewCart = page.getByRole("link", { name: "View cart (2)" });
  await expect(viewCart).toHaveAttribute("href", cartDestination("visiting"));
  lines = [];
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await expect(viewCart).toHaveCount(0);
  lines = [{ id: "water-refill", quantity: 2 }];
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await expect(viewCart).toBeVisible();
  await page.route(url => url.pathname === "/app/cart", route => route.fulfill({
    contentType: "text/html", body: "<!doctype html><title>Cart</title><h1>Platform cart</h1>"
  }));
  await viewCart.click();
  await expect(page).toHaveURL(cartDestination("visiting"));
  await expect(page.getByRole("heading", { name: "Platform cart" })).toBeVisible();
});

test("keeps the confirmed Water Can quantity when a cart refresh fails", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const refill = { id: "refill", name: "Water refill", price_minor: 3500, currency: "INR" };
  await page.route("**/api/customer/v1/applications/water-can/workspace", route =>
    route.fulfill({ json: { offering_slug: "water-can", fixture: false } }));
  await page.route("**/api/app/v1/onboarding/memberships", route =>
    route.fulfill({ json: { memberships: [{ zone_id: "home", name: "Lakeview", membership_type: "resident" }] } }));
  await page.route(url => url.pathname === "/api/offering/v1/menus", route =>
    route.fulfill({ json: { menus: [{ provider_id: "supply", provider_name: "Water Supply" }], items: [refill] } }));
  let quantity = 0;
  let writes = 0;
  let failedRefresh = false;
  await page.route(url => url.pathname === "/api/offering/v1/cart", async route => {
    if (route.request().method() === "PUT") {
      if (++writes === 1) return route.fulfill({ status: 503, json: { detail: "Cart temporarily unavailable." } });
      quantity = route.request().postDataJSON().quantity;
      return route.fulfill({ status: 204 });
    }
    if (quantity && !failedRefresh) {
      failedRefresh = true;
      return route.fulfill({ status: 503, json: { detail: "Cart temporarily unavailable." } });
    }
    return route.fulfill({ json: { version: quantity, lines: quantity ? [{ ...refill, quantity }] : [], groups: [] } });
  });
  await signIn(page, "customer");
  const card = page.getByRole("article").filter({ hasText: "Water refill" });
  const count = card.getByRole("status", { name: "Quantity in cart for Water refill" });
  const add = card.getByRole("button", { name: "Add one Water refill" });
  await add.click();
  await expect(card.getByRole("alert")).toHaveText("Cart temporarily unavailable.");
  await expect(count).toHaveText("0");
  await add.click();
  await expect(count).toHaveText("1");
  await expect(add).toBeDisabled();
  await expect(card.getByRole("alert")).toHaveText("Quantity updated. Refresh the cart to keep editing.");
  await page.screenshot({ path: testInfo.outputPath("water-can-confirmed-quantity-retry-320.png") });
  await card.getByRole("button", { name: "Retry cart" }).click();
  await expect(add).toBeEnabled();
  await expect(add).toBeFocused();
  await expect(count).toHaveText("1");
  await expect(card.getByRole("alert")).toHaveText("");
  expect(writes).toBe(2);
});

test("switches fixture cases in the preview without losing the demo cart", async ({ page }, testInfo) => {
  test.skip(!testInfo.config.metadata.fixtureCases, "Requires a kit with fixture cases.");
  await signIn(page, "customer");
  const picker = page.getByRole("combobox", { name: "Fixture case" });
  const apply = page.getByRole("button", { name: "Apply case" });
  await expect(picker).toHaveValue("ready");
  await page.getByRole("button", { name: "Add one Water refill · 10 L" }).click();
  await expect(page.getByRole("button", { name: "Cart (1)", exact: true })).toBeVisible();

  await picker.selectOption("no-zonity");
  await apply.click();
  await expect(page.getByRole("link", { name: "Find a Zonity" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cart" })).toHaveCount(0);

  await picker.selectOption("no-coverage");
  await apply.click();
  await expect(page.getByText("No suppliers serve Water Can in this Zonity yet.")).toBeVisible();
  await page.getByRole("button", { name: "Cart", exact: true }).click();
  await expect(page.getByText("Your fixture cart is empty.")).toBeVisible();

  await picker.selectOption("offering-disabled");
  await Promise.all([page.waitForEvent("load"), apply.click()]);
  await signIn(page, "provider");
  await expect(picker).toHaveValue("offering-disabled");
  await expect(page.getByText("Enable Water Can access for this business to edit its menu.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add item", exact: true })).toBeHidden();

  await picker.selectOption("ready");
  await apply.click();
  await expect(page.getByRole("button", { name: "Add item", exact: true })).toBeVisible();
  await signIn(page, "customer");
  await expect(picker).toHaveValue("ready");
  await expect(page.getByRole("button", { name: "Cart (1)", exact: true })).toBeVisible();
});

test("switches supplier menus, groups cart items, and routes orders to each supplier", async ({ page }, testInfo) => {
  test.skip(!testInfo.config.metadata.fixtureCases, "Requires a kit with fixture cases.");
  await signIn(page, "customer");
  await page.getByRole("combobox", { name: "Fixture case" }).selectOption("two-suppliers");
  await page.getByRole("button", { name: "Apply case" }).click();

  const supplier = page.getByRole("combobox", { name: "Supplier", exact: true });
  const menu = page.getByRole("region", { name: "Water Can menu" });
  await expect(supplier.getByRole("option")).toHaveText(["Choose a supplier", "Southside Water Supply", "Blue Spring Water Depot"]);

  await supplier.selectOption({ label: "Southside Water Supply" });
  await expect(menu.getByRole("heading", { name: "Southside Water Supply" })).toBeVisible();
  await menu.getByRole("button", { name: "Add one Water refill · 10 L" }).click();
  await expect(page.getByRole("button", { name: "Cart (1)", exact: true })).toBeVisible();

  await supplier.selectOption({ label: "Blue Spring Water Depot" });
  await expect(menu.getByRole("heading", { name: "Blue Spring Water Depot" })).toBeVisible();
  await expect(menu.getByRole("heading", { level: 3 })).toHaveText(["Purified water refill · 12 L", "Dispenser water can · 20 L"]);
  await menu.getByRole("button", { name: "Add one Purified water refill · 12 L" }).click();
  await expect(page.getByRole("button", { name: "Cart (2)", exact: true })).toBeVisible();

  await page.goto(`${customerApp}?zone_id=fixture-market-court`);
  await expect(menu.getByRole("heading", { name: "Southside Water Supply" })).toBeVisible();
  await expect(supplier).toBeHidden();
  await page.goto(customerApp);
  const cart = page.getByRole("banner").getByRole("button", { name: "Cart (2)", exact: true });
  await expect(cart.locator(".cart-badge")).toHaveText("2");
  await supplier.selectOption({ label: "Southside Water Supply" });
  await expect(menu.getByRole("status", { name: "Quantity in cart for Water refill · 10 L" })).toHaveText("1");
  await expect(menu.getByRole("heading", { name: "Purified water refill · 12 L" })).toBeHidden();
  await cart.click();
  await page.getByRole("banner").getByRole("button", { name: "Back to Water Can" }).click();
  await expect(supplier).toHaveValue("fixture-water-supply");
  await expect(menu.getByRole("status", { name: "Quantity in cart for Water refill · 10 L" })).toHaveText("1");
  await expect(cart).toBeFocused();
  await cart.click();
  await expect(menu.getByRole("heading", { name: "Fixture cart" })).toBeVisible();
  await page.goBack();
  await expect(menu.getByRole("heading", { name: "Southside Water Supply" })).toBeVisible();
  await cart.click();
  const southside = menu.getByRole("region", { name: "Southside Water Supply" });
  const blueSpring = menu.getByRole("region", { name: "Blue Spring Water Depot" });
  await expect(southside.getByRole("heading", { name: "Southside Water Supply" })).toBeVisible();
  await expect(southside.getByRole("listitem")).toHaveText(["1 × Water refill · 10 L"]);
  await expect(blueSpring.getByRole("heading", { name: "Blue Spring Water Depot" })).toBeVisible();
  await expect(blueSpring.getByRole("listitem")).toHaveText(["1 × Purified water refill · 12 L"]);
  await page.getByRole("button", { name: "Place fixture order" }).click();
  await expect(page.getByText("Fixture order placed.", { exact: false })).toBeVisible();

  await signIn(page, "provider");
  const providerApp = "/provider/mini-apps/water-can/";
  const header = page.getByRole("banner");
  const home = header.getByRole("link", { name: "Dashboard", exact: true });
  const orders = page.getByRole("region", { name: "Water Can orders" });
  await expect(page.getByText("Select a business in your provider workspace, then open Water Can.")).toBeVisible();
  await expect(home).toHaveAttribute("href", "/provider");
  await expect(orders).toHaveCount(0);
  await page.goto(providerApp + "?provider_id=fixture-water-supply");
  await expect(page.getByRole("combobox", { name: "Business" })).toHaveCount(0);
  await expect(home).toHaveAttribute("href", "/provider?provider_id=fixture-water-supply");
  await expect(header).toContainText("Admin · Southside Water Supply");
  await expect(page.getByRole("link", { name: "Switch business" })).toHaveAttribute("href", "/provider");
  await expect(orders.getByRole("article")).toHaveCount(1);
  await expect(orders.getByRole("listitem")).toHaveText(["1 × Water refill · 10 L"]);
  await orders.getByRole("button", { name: "Accept order" }).click();
  await expect(orders.getByRole("button", { name: "Complete delivery" })).toBeVisible();
  async function confirmSupplierDelivery() {
    await orders.getByRole("button", { name: "Complete delivery" }).click();
    const delivery = page.getByRole("dialog", { name: "Confirm delivery" });
    await delivery.getByRole("spinbutton").first().fill("1");
    await delivery.getByRole("spinbutton", { name: "Empty cans returned" }).fill("0");
    await delivery.getByRole("button", { name: "Confirm delivery" }).click();
    await expect(delivery).toHaveCount(0);
  }
  await confirmSupplierDelivery();
  await page.goto(providerApp + "?provider_id=fixture-blue-spring");
  await expect(home).toHaveAttribute("href", "/provider?provider_id=fixture-blue-spring");
  await expect(header).toContainText("Admin · Blue Spring Water Depot");
  await expect(orders.getByRole("article")).toHaveCount(1);
  await expect(orders.getByRole("listitem")).toHaveText(["1 × Purified water refill · 12 L"]);
  await expect(orders.getByRole("button", { name: "Accept order" })).toBeVisible();
  await expect(orders.getByRole("button", { name: "Complete delivery" })).toBeHidden();
  await orders.getByRole("button", { name: "Accept order" }).click();
  await confirmSupplierDelivery();
  await page.getByRole("combobox", { name: "Order status" }).selectOption("fulfilled");
  await orders.getByRole("button", { name: "Customer khata" }).click();
  const providerKhata = page.getByRole("dialog", { name: "Customer khata" });
  await expect(providerKhata.locator(".khata-money-totals dd").first()).toHaveText("1");
  await expect(providerKhata.locator(".khata-money-totals dd").last()).toHaveText("₹42.00");
  await providerKhata.getByRole("button", { name: "Close" }).click();
  await page.goto(providerApp + "?provider_id=unavailable-business");
  await expect(page.getByText("This business is unavailable.", { exact: false })).toBeVisible();
  await expect(orders).toHaveCount(0);
  await expect(home).toHaveAttribute("href", "/provider");
  await expect(header).not.toContainText("Blue Spring Water Depot");
  await signIn(page, "customer");
  await page.getByRole("button", { name: "My khata" }).click();
  const customerKhata = page.getByRole("dialog", { name: "My khata" });
  await expect(customerKhata.locator("section:has(.khata-money-totals) h4")).toHaveText(["Blue Spring Water Depot", "Southside Water Supply"], { useInnerText: true });
  const southsideStatement = customerKhata.locator("section:has(.khata-money-totals)").filter({ hasText: "Southside Water Supply" });
  const blueSpringStatement = customerKhata.locator("section:has(.khata-money-totals)").filter({ hasText: "Blue Spring Water Depot" });
  await expect(southsideStatement.locator(".khata-money-totals dd").last()).toHaveText("₹35.00");
  await expect(blueSpringStatement.locator(".khata-money-totals dd").last()).toHaveText("₹42.00");
  await expect(southsideStatement.locator(".khata-can-totals dd").last()).toHaveText("1");
  await expect(blueSpringStatement.locator(".khata-can-totals dd").last()).toHaveText("1");
});

test("offers provider sign-in when the appliance session has expired", async ({ page }) => {
  await page.route("**/api/provider/v1/auth/session", route => route.fulfill({ status: 401, json: {} }));
  await page.route("**/provider/mini-apps/water-can/fixture.mjs", route => route.fulfill({ status: 404 }));
  await page.goto("/provider/mini-apps/water-can/");
  const signIn = new URL(await page.getByRole("link", { name: "Sign in as provider" }).getAttribute("href"), page.url());
  expect(signIn.pathname).toBe("/provider/login");
  expect(signIn.searchParams.get("next")).toBe(new URL(page.url()).pathname + new URL(page.url()).search);
});

test("links an internal provider back to their scoped profile", async ({ page }) => {
  await page.route("**/api/provider/v1/auth/session", route => route.fulfill({ json: { authenticated: true } }));
  await page.route("**/api/provider/v1/applications/water-can/workspace", route =>
    route.fulfill({ json: { fixture: false, offering_slug: "water-can" } }));
  await page.route("**/api/provider/v1/provider/me?provider_id=internal", route => route.fulfill({ json: {
    providers: [{ id: "internal", name: "Lakeview Administration", provider_type: "internal", active: true }],
    selected_provider_id: "internal", role: "provider-admin"
  } }));

  await page.goto("/provider/mini-apps/water-can/?provider_id=internal");
  await expect(page.getByText("Water Can is available to active external providers.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open provider profile" })).toHaveAttribute("href", "/provider/profile?provider_id=internal");
  await expect(page.getByRole("region", { name: "Water Can orders" })).toHaveCount(0);
});

test("opens the scoped Work queue from the old provider Water Can link", async ({ page }) => {
  await page.route("**/api/provider/v1/auth/session", route => route.fulfill({ json: { authenticated: true } }));
  await page.route("**/api/provider/v1/applications/water-can/workspace", route =>
    route.fulfill({ json: { offering_slug: "water-can", fixture: false } }));
  await page.route("**/api/provider/v1/provider/me?provider_id=water-supply", route => route.fulfill({ json: {
    providers: [{ id: "water-supply", name: "Water Supply", provider_type: "external", active: true }],
    selected_provider_id: "water-supply", role: "provider-admin"
  } }));
  await page.route("**/provider/work?**", route => route.fulfill({ contentType: "text/html", body: "<h1>Work</h1>" }));
  await page.goto("/provider/mini-apps/water-can/?provider_id=water-supply");
  await expect(page).toHaveURL(/\/provider\/work\?provider_id=water-supply&offering=water-can$/);
  await expect(page.getByRole("heading", { name: "Work" })).toBeVisible();
});

test("resets both demo carts, orders, and menu changes in the same preview", async ({ page }, testInfo) => {
  test.skip(!testInfo.config.metadata.fixtureCases, "Requires a kit with fixture cases.");
  await signIn(page, "customer");
  await page.getByRole("button", { name: "Add one Water refill · 5 L" }).click();
  await page.getByRole("button", { name: "Cart (1)", exact: true }).click();
  await page.getByRole("button", { name: "Place fixture order" }).click();
  await expect(page.getByText("Fixture order placed.", { exact: false })).toBeVisible();
  await page.reload();

  await page.getByRole("button", { name: "Add one Water refill · 10 L" }).click();
  await expect(page.getByRole("button", { name: "Cart (1)", exact: true })).toBeVisible();
  await page.goto(`${customerApp}?zone_id=fixture-market-court`);
  await page.getByRole("button", { name: "Add one Water refill · 15 L" }).click();
  await expect(page.getByRole("button", { name: "Cart (1)", exact: true })).toBeVisible();

  await signIn(page, "provider");
  const orders = page.getByRole("region", { name: "Water Can orders" });
  const menu = page.getByRole("region", { name: "Water Can menu management" });
  const originalItem = menu.getByRole("heading", { name: "New water can", exact: true });
  await expect(orders.getByRole("listitem")).toHaveText(["1 × Water refill · 5 L"]);
  await menu.getByRole("button", { name: "Delete item New water can" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete item" }).click();
  await expect(originalItem).toBeHidden();

  const picker = page.getByRole("combobox", { name: "Fixture case" });
  const apply = page.getByRole("button", { name: "Apply case" });
  await picker.selectOption("no-coverage");
  await Promise.all([page.waitForEvent("load"), apply.click()]);
  await expect(picker).toHaveValue("no-coverage");
  const reset = page.getByRole("button", { name: "Reset fixture" });
  page.once("dialog", dialog => dialog.dismiss());
  await reset.click();
  await expect(originalItem).toBeHidden();
  await expect(orders.getByRole("listitem")).toHaveCount(1);

  page.once("dialog", dialog => dialog.accept());
  await Promise.all([page.waitForEvent("load"), reset.click()]);
  await expect(picker).toHaveValue("no-coverage");
  await expect(originalItem).toBeVisible();
  await expect(orders.getByText("No Water Can orders match this view.")).toBeVisible();

  await picker.selectOption("ready");
  await Promise.all([page.waitForEvent("load"), apply.click()]);
  await signIn(page, "customer");
  await expect(page.getByRole("heading", { name: "New water can · 20 L" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cart", exact: true })).toBeVisible();
  await page.goto(`${customerApp}?zone_id=fixture-market-court`);
  await expect(page.getByRole("heading", { name: "New water can · 20 L" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cart", exact: true })).toBeVisible();
});

test("confirms item deletion in the provider menu", async ({ page }) => {
  await signIn(page, "provider");
  const menu = page.getByRole("region", { name: "Water Can menu management" });
  await expect(page.getByRole("link", { name: "Item delivery coverage", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Offering access", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Zonities we serve", exact: true })).toHaveCount(0);
  const remove = menu.getByRole("button", { name: "Delete item Water refill" });
  await remove.click();
  const dialog = page.getByRole("dialog", { name: "Delete Water Can item?" });
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(remove).toBeFocused();
  await expect(menu.getByRole("heading", { name: "Water refill" })).toBeVisible();
  await remove.click();
  await dialog.getByRole("button", { name: "Delete item" }).click();
  await expect(menu.getByRole("heading", { name: "Water refill", exact: true })).toHaveCount(0);
  await expect(menu.getByRole("heading", { name: "New water can", exact: true })).toBeVisible();
  await expect(menu.getByRole("button", { name: "Add item", exact: true })).toBeFocused();
  await page.reload();
  await expect(menu.getByRole("heading", { name: "Water can with tap", exact: true })).toBeVisible();
  await expect(menu.getByRole("heading", { name: "Water refill", exact: true })).toHaveCount(0);
});

test.describe("Water Can delivery times on the customer device", () => {
  test.use({ timezoneId: "UTC", locale: "en-GB" });

  test("Water Can shows the supplier's next and following delivery windows for the selected Zonity", async ({ page }, testInfo) => {
    test.skip(!testInfo.config.metadata.fixtureCases, "Requires a kit with fixture cases.");
    await page.setViewportSize({ width: 320, height: 800 });
    await signIn(page, "customer");
    await page.getByLabel("Fixture case").selectOption("scheduled");
    await page.getByRole("button", { name: "Apply case" }).click();
    await expect(page.getByRole("heading", { name: "Southside Water Supply" })).toBeVisible();
    const delivery = page.getByRole("region", { name: "Delivery slots" });
    const slots = delivery.getByRole("listitem");
    await expect(delivery.getByRole("heading", { name: "Delivery slots" })).toBeVisible();
    await expect(slots).toHaveCount(3);
    await expect(slots.first()).toContainText("Next delivery");
    await expect(slots.first()).toHaveClass(/delivery-slot--next/);
    await expect(slots.first().getByText("Order by 10:30", { exact: true })).toBeVisible();
    await expect(slots.last()).toContainText(/23:30\s*–\s*.+, 00:30/);
    await expect(delivery.locator("a, button, [tabindex]")).toHaveCount(0);
    await expect(delivery).not.toContainText("IST");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await delivery.screenshot({ path: testInfo.outputPath("delivery-slots-320.png") });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => localStorage.setItem("zonited.member.time-zone", "Asia/Kolkata"));
    await page.reload();
    await expect(delivery.getByText("Order by 16:00", { exact: true })).toBeVisible();
    await expect(slots.last()).toContainText(/05:00\s*–\s*06:00/);
    await delivery.screenshot({ path: testInfo.outputPath("delivery-slots-1440.png") });
    await page.goto(`${customerApp}?zone_id=fixture-market-court`);
    await expect(delivery).toHaveCount(0);
  });
});
