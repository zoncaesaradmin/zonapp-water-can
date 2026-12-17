import { action, announce, element, field, link, money, option, request, run, url } from "./workspace.js";

const menusPath = "/api/offering/v1/menus";
const cartPath = "/api/offering/v1/cart";

export async function customerScreen(content, offering, fixture) {
  const { memberships } = await request("/api/app/v1/onboarding/memberships");
  if (!memberships.length) {
    content.append(element("p", "Join a Zonity to see which suppliers deliver there."), link("Find a Zonity", "/app/discover"));
    return;
  }
  const controls = element("div", undefined, { className: "panel" });
  const zone = field(controls, "Delivery Zonity", "select");
  option(zone, "", "Choose a Zonity");
  for (const member of memberships) option(zone, member.zone_id, member.name);
  const preferred = new URLSearchParams(location.search).get("zone_id");
  zone.value = memberships.find(member => member.zone_id === preferred)?.zone_id ?? (memberships.length === 1 ? memberships[0].zone_id : "");
  const current = element("section", undefined, { ariaLabel: "Available suppliers" });
  content.append(controls, current);
  async function selectZone() {
    current.replaceChildren();
    if (!zone.value) return;
    const shelf = element("div");
    current.append(shelf);
    await showSuppliers(shelf, zone.value, offering, fixture);
  }
  zone.onchange = () => run(null, selectZone);
  if (zone.value) await selectZone();
}

async function showSuppliers(shelf, zoneID, offering, fixture) {
  const navigation = element("nav", undefined, { className: "actions", ariaLabel: "Cart and orders" });
  const cartLink = link("Open platform cart", url("/app/cart", { zone_id: zoneID }), "action");
  navigation.append(cartLink, link("Order activity", "/app/activity"));
  if (fixture) {
    navigation.replaceChildren(action("Open fixture cart", async () => fixtureCart(selection, zoneID)), link("Order activity", "/app/activity"));
  }
  const suppliers = element("div");
  const selection = element("section", undefined, { ariaLabel: "Water Can menu" });
  shelf.append(navigation, suppliers, selection);

  const menuQuery = { geo_zone_id: zoneID, offering_slug: offering };
  async function queryMenus(query) {
    try {
      return await request(url(menusPath, { ...menuQuery, ...query }));
    } catch (error) {
      if (error.status === 404) return { menus: [], items: [] };
      throw error;
    }
  }

  async function loadCart() {
    const cart = await request(url(cartPath, { geo_zone_id: zoneID }));
    const count = cart.lines.reduce((total, row) => total + row.quantity, 0);
    cartLink.textContent = count ? `Open platform cart (${count})` : "Open platform cart";
    return cart;
  }

  async function showItems(id, name) {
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
    const quantityFields = new Map();
    const itemIDs = new Set();
    const amounts = () => new Map(cart.lines.map(line => [line.id, line.quantity]));

    function updateQuantityLabels() {
      for (const [id, output] of quantityFields) {
        output.textContent = `${amounts().get(id) ?? 0} in cart`;
      }
    }

    async function pageItems(cursor = "") {
      const page = await queryMenus({ provider_id: id, item_cursor: cursor });
      if (!cursor && !page.items.length) items.append(element("p", "This supplier has no published Water Can items."));
      for (const item of page.items) {
        if (itemIDs.has(item.id)) continue;
        itemIDs.add(item.id);
        const card = element("article");
        const description = item.variant ? `${item.name} · ${item.variant}` : item.name;
        const controls = element("div", undefined, { className: "actions" });
        const quantity = element("output", `${amounts().get(item.id) ?? 0} in cart`);
        quantityFields.set(item.id, quantity);
        const change = delta => async () => {
          const next = Math.max(0, (amounts().get(item.id) ?? 0) + delta);
          try {
            await request(cartPath, "PUT", { geo_zone_id: zoneID, item_id: item.id, quantity: next, version: cart.version });
          } catch (error) {
            if (error.status === 409) {
              cart = await loadCart();
              updateQuantityLabels();
              throw new Error("The cart changed. Review the latest quantity and try again.");
            }
            throw error;
          }
          cart = await loadCart();
          updateQuantityLabels();
          announce("Platform cart updated.");
        };
        const remove = action("Remove one", change(-1));
        const add = action("Add one", change(1), "");
        remove.setAttribute("aria-label", `Remove one ${description}`);
        add.setAttribute("aria-label", `Add one ${description}`);
        controls.append(remove, quantity, add);
        card.append(element("h3", description));
        if (item.description) card.append(element("p", item.description));
        card.append(element("strong", money(item.price_minor, item.currency)), controls);
        items.append(card);
      }
      controls.replaceChildren();
      if (page.next_item) controls.append(action("More items", () => pageItems(page.next_item)));
    }
    await pageItems();
  }

  const first = await queryMenus({});
  if (!first.menus.length) {
    suppliers.append(element("p", "No suppliers serve Water Can in this Zonity yet."));
    return;
  }
  if (first.menus.length === 1 && !first.next_cursor) {
    const [supplier] = first.menus;
    await showItems(supplier.provider_id, supplier.provider_name);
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
  picker.onchange = () => run(null, () => picker.value ? showItems(picker.value, choices.get(picker.value)) : selection.replaceChildren());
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

async function fixtureCart(target, zone) {
  target.replaceChildren();
  const cart = await request(url(cartPath, { geo_zone_id: zone }));
  target.append(element("h2", "Fixture cart"));
  if (!cart.lines.length) {
    target.append(element("p", "Your fixture cart is empty."));
    return;
  }
  for (const row of cart.lines) target.append(element("p", `${row.quantity} × ${row.name} · ${row.variant}`));
  const place = action("Place fixture order", async () => {
    await request("/api/offering/v1/purchases", "POST", { geo_zone_id: zone });
    target.replaceChildren(element("p", "Fixture order placed. Open the provider screen to fulfill it."));
  }, "");
  target.append(place);
}
