import { action, element, field, link, money, option, request, run, url } from "./workspace.js";
import { showKhata } from "./khata.js";

const menusPath = "/api/offering/v1/menus";
const cartPath = "/api/offering/v1/cart";
const cartLabel = "Cart";
const membershipPriority = { resident: 0, non_resident: 1 };

export async function customerScreen(content, offering, fixture, cartShortcut) {
  const { memberships } = await request("/api/app/v1/onboarding/memberships");
  const khata = action("My khata", () => showKhata(khata));
  const shortcuts = element("div", undefined, { className: "actions" });
  shortcuts.append(khata);
  content.append(shortcuts);
  if (!memberships.length) {
    content.append(element("p", "Join a Zonity to see which suppliers deliver there."), link("Find a Zonity", "/app/discover"));
    return;
  }
  const orderedMemberships = [...memberships].sort((first, second) =>
    (membershipPriority[first.membership_type] ?? 2) - (membershipPriority[second.membership_type] ?? 2)
  );
  const preferred = new URLSearchParams(location.search).get("zone_id");
  const zoneID = memberships.find(member => member.zone_id === preferred)?.zone_id ?? orderedMemberships[0].zone_id;
  const shelf = element("section", undefined, { ariaLabel: "Available suppliers" });
  content.append(shelf);
  await showSuppliers(shelf, zoneID, offering, fixture, cartShortcut);
}

async function showSuppliers(shelf, zoneID, offering, fixture, cartShortcut) {
  const suppliers = element("div");
  const selection = element("section", undefined, { ariaLabel: "Water Can menu" });
  let refreshPrices;
  let restoreCart = loadCart;
  let cartWrites = 0;
  const cartHref = url("/app/cart", { zone_id: zoneID });
  const cartActions = element("div", undefined, { className: "cart-actions", hidden: true });
  const cartControl = fixture
    ? action("", openFixtureCart, "cart-control")
    : link("", cartHref, "cart-control");
  const viewCart = fixture ? action("View cart", openFixtureCart, "action") : link("View cart", cartHref, "action");
  const checkoutControls = [cartControl, viewCart];
  for (const control of checkoutControls) {
    control.addEventListener("click", event => {
      if (cartWrites > 0) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, { capture: true });
  }
  cartControl.append(document.querySelector("#cart-content").content.cloneNode(true));
  cartActions.append(viewCart);
  const badge = cartControl.querySelector(".cart-badge");
  setCartCount(0);
  cartShortcut.replaceChildren(cartControl);
  shelf.append(suppliers, selection, cartActions);

  const menuQuery = { geo_zone_id: zoneID, offering_slug: offering };
  async function queryMenus(query) {
    try {
      return await request(url(menusPath, { ...menuQuery, ...query }));
    } catch (error) {
      if (error.status === 404) return { menus: [], items: [] };
      throw error;
    }
  }

  function refreshVisiblePrices() {
    if (!document.hidden) refreshPrices?.();
  }
  window.addEventListener("focus", refreshVisiblePrices);
  document.addEventListener("visibilitychange", refreshVisiblePrices);
  window.addEventListener("pageshow", event => {
    if (!event.persisted) return;
    refreshVisiblePrices();
    if (cartWrites === 0) void restoreCart().catch(() => {});
  });

  async function loadCart() {
    const cart = await request(url(cartPath, { geo_zone_id: zoneID }));
    setCartCount(cart.lines.reduce((total, row) => total + row.quantity, 0));
    return cart;
  }

  function setCartCount(count) {
    const label = count ? `${cartLabel} (${count})` : cartLabel;
    cartControl.ariaLabel = label;
    cartControl.title = label;
    badge.textContent = count > 99 ? "99+" : count;
    badge.hidden = count === 0;
    viewCart.textContent = count ? `View cart (${count})` : "View cart";
    cartActions.hidden = count === 0;
  }

  function updateCheckoutControls() {
    for (const control of checkoutControls) control.ariaDisabled = cartWrites > 0 ? "true" : null;
  }

  async function openFixtureCart() {
    await fixtureCart(selection, zoneID, loadCart, setCartCount);
    restoreCart = loadCart;
    cartActions.hidden = true;
  }

  async function showItems(id, name) {
    restoreCart = loadCart;
    selection.replaceChildren();
    const menu = element("div");
    selection.append(menu);
    let cart;
    try {
      cart = await loadCart();
    } catch {
      menu.append(element("p", "The cart is unavailable."), action("Retry cart", () => showItems(id, name)));
      return;
    }
    const heading = element("h2", name);
    menu.append(heading);
    const items = element("div");
    const controls = element("div", undefined, { className: "actions" });
    menu.append(items, controls);
    const cards = new Map();
    const loadedPages = new Set();
    const amounts = () => new Map(cart.lines.map(line => [line.id, line.quantity]));
    let saving = false;
    let refreshing = false;

    function updateQuantities() {
      const quantities = amounts();
      for (const [id, { quantity, remove, add }] of cards) {
        const count = quantities.get(id) ?? 0;
        if (quantity.value !== String(count)) quantity.value = count;
        remove.disabled = count === 0;
        remove.ariaDisabled = String(saving);
        add.ariaDisabled = String(saving);
      }
    }

    restoreCart = async () => {
      const latest = await loadCart();
      if (menu.isConnected && !saving) {
        cart = latest;
        updateQuantities();
      }
    };

    function updatePrice(item) {
      const { price, detail } = cards.get(item.id);
      price.textContent = money(item.price_minor, item.currency);
      const adjustment = item.customer_adjustment_minor;
      detail.hidden = !adjustment;
      detail.textContent = adjustment
        ? `${money(item.base_price_minor, item.currency)} base ${adjustment > 0 ? "+" : "−"} ${money(Math.abs(adjustment), item.currency)} customer adjustment per can`
        : "";
    }

    async function pageItems(cursor = "") {
      const page = await queryMenus({ provider_id: id, item_cursor: cursor });
      if (!cursor && !page.items.length) items.append(element("p", "This supplier has no published Water Can items."));
      for (const item of page.items) {
        if (cards.has(item.id)) continue;
        const card = element("article");
        const description = item.variant ? `${item.name} · ${item.variant}` : item.name;
        const purchase = element("div", undefined, { className: "actions" });
        const stepper = element("div", undefined, { className: "quantity-stepper" });
        const quantity = element("output", undefined, { ariaLabel: `Quantity in cart for ${description}` });
        const change = delta => () => run(null, async () => {
          if (saving) return;
          const next = Math.max(0, (amounts().get(item.id) ?? 0) + delta);
          saving = true;
          cartWrites += 1;
          updateCheckoutControls();
          updateQuantities();
          try {
            await request(cartPath, "PUT", { geo_zone_id: zoneID, item_id: item.id, quantity: next, version: cart.version });
            cart = await loadCart();
          } catch (error) {
            if (error.status !== 409) throw error;
            cart = await loadCart();
            throw new Error("The cart changed. Review the latest quantity and try again.");
          } finally {
            saving = false;
            cartWrites -= 1;
            updateCheckoutControls();
            updateQuantities();
          }
        });
        const remove = element("button", "−", { type: "button", ariaLabel: `Remove one ${description}`, onclick: change(-1) });
        const add = element("button", "+", { type: "button", ariaLabel: `Add one ${description}`, onclick: change(1) });
        const price = element("strong");
        const detail = element("p");
        cards.set(item.id, { quantity, remove, add, price, detail });
        stepper.append(remove, quantity, add);
        purchase.append(price, stepper);
        card.append(element("h3", description));
        if (item.description) card.append(element("p", item.description));
        card.append(purchase, detail);
        updatePrice(item);
        items.append(card);
      }
      loadedPages.add(cursor);
      updateQuantities();
      controls.replaceChildren();
      if (page.next_item) controls.append(action("More items", () => pageItems(page.next_item)));
    }
    await pageItems();
    if (!menu.isConnected) return;
    refreshPrices = async () => {
      if (refreshing || !menu.isConnected) return;
      refreshing = true;
      try {
        const pages = await Promise.all([...loadedPages].map(item_cursor => queryMenus({ provider_id: id, item_cursor })));
        for (const page of pages) {
          for (const item of page.items) if (cards.has(item.id)) updatePrice(item);
        }
      } catch {
        // Keep the last displayed rates during a background read failure.
      } finally {
        refreshing = false;
      }
    };
  }

  const first = await queryMenus({});
  if (first.menus.length === 1 && !first.next_cursor) {
    const [supplier] = first.menus;
    await showItems(supplier.provider_id, supplier.provider_name);
    return;
  }
  // An existing cart is available before a supplier is selected.
  await loadCart().catch(() => {});
  if (!first.menus.length) {
    suppliers.append(element("p", "No suppliers serve Water Can in this Zonity yet."));
    return;
  }

  const picker = field(suppliers, "Supplier", "select");
  option(picker, "", "Choose a supplier");
  const choices = new Map();
  const append = page => {
    for (const supplier of page.menus) {
      if (choices.has(supplier.provider_id)) continue;
      choices.set(supplier.provider_id, supplier.provider_name);
      option(picker, supplier.provider_id, supplier.provider_name);
    }
  };
  append(first);
  picker.onchange = () => run(null, () => {
    if (picker.value) return showItems(picker.value, choices.get(picker.value));
    restoreCart = loadCart;
    selection.replaceChildren();
  });
  let cursor = first.next_cursor;
  if (cursor) {
    const more = action("More suppliers", async () => {
      const page = await queryMenus({ cursor });
      append(page);
      cursor = page.next_cursor;
      more.hidden = !cursor;
    });
    suppliers.append(more);
  }
}

async function fixtureCart(target, zone, loadCart, setCartCount) {
  target.replaceChildren();
  const cart = await loadCart();
  const heading = element("h2", "Fixture cart", { tabIndex: -1 });
  target.append(heading);
  heading.focus();
  if (!cart.groups.length) {
    target.append(element("p", "Your fixture cart is empty."));
    return;
  }
  for (const group of cart.groups) {
    const section = element("section", undefined, { className: "panel", ariaLabel: group.provider_name });
    const items = element("ul");
    for (const row of group.lines) items.append(element("li", `${row.quantity} × ${row.name} · ${row.variant}`));
    section.append(element("h3", group.provider_name), items);
    const totals = new Map();
    for (const row of group.lines) totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.price_minor * row.quantity);
    for (const [currency, total] of totals) section.append(element("p", `Total ${money(total, currency)}`));
    target.append(section);
  }
  const place = action("Place fixture order", async () => {
    await request("/api/offering/v1/purchases", "POST", { geo_zone_id: zone });
    setCartCount(0);
    target.replaceChildren(element("p", "Fixture order placed. Open the provider screen to fulfill it."));
  }, "");
  target.append(place);
}
