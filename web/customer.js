import { action, element, field, link, money, option, request, run, url } from "./workspace.js";

const menusPath = "/api/offering/v1/menus";
const cartPath = "/api/offering/v1/cart";
const cartLabel = "Open Cart";
const membershipPriority = { resident: 0, non_resident: 1 };

export async function customerScreen(content, offering, fixture, header) {
  const { memberships } = await request("/api/app/v1/onboarding/memberships");
  if (!memberships.length) {
    content.append(element("p", "Join a Zonity to see which suppliers deliver there."), link("Find a Zonity", "/app/discover"));
    return;
  }
  const controls = element("div", undefined, { className: "panel" });
  const zone = field(controls, "Delivery Zonity", "select");
  const orderedMemberships = [...memberships].sort((first, second) =>
    (membershipPriority[first.membership_type] ?? 2) - (membershipPriority[second.membership_type] ?? 2)
  );
  for (const member of orderedMemberships) option(zone, member.zone_id, member.name);
  const preferred = new URLSearchParams(location.search).get("zone_id");
  zone.value = memberships.find(member => member.zone_id === preferred)?.zone_id ?? orderedMemberships[0].zone_id;
  const current = element("section", undefined, { ariaLabel: "Available suppliers" });
  content.append(controls, current);
  async function selectZone() {
    const membership = memberships.find(member => member.zone_id === zone.value);
    header.setContext(membership?.membership_type, membership?.name);
    current.replaceChildren();
    const shelf = element("div");
    current.append(shelf);
    await showSuppliers(shelf, zone.value, offering, fixture);
  }
  zone.onchange = () => run(null, selectZone);
  await selectZone();
}

async function showSuppliers(shelf, zoneID, offering, fixture) {
  const navigation = element("nav", undefined, { className: "actions", ariaLabel: "Cart and orders" });
  const suppliers = element("div");
  const selection = element("section", undefined, { ariaLabel: "Water Can menu" });
  const cartControl = fixture
    ? action(cartLabel, () => fixtureCart(selection, zoneID, cartControl))
    : link(cartLabel, url("/app/cart", { zone_id: zoneID }), "action");
  navigation.append(cartControl, link("Order activity", "/app/activity"));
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
    cartControl.textContent = count ? `${cartLabel} (${count})` : cartLabel;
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
    const quantityControls = new Map();
    const amounts = () => new Map(cart.lines.map(line => [line.id, line.quantity]));
    let saving = false;

    function updateQuantities() {
      const quantities = amounts();
      for (const [id, { quantity, remove, add }] of quantityControls) {
        const count = quantities.get(id) ?? 0;
        if (quantity.value !== String(count)) quantity.value = count;
        remove.disabled = count === 0;
        remove.ariaDisabled = String(saving);
        add.ariaDisabled = String(saving);
      }
    }

    async function pageItems(cursor = "") {
      const page = await queryMenus({ provider_id: id, item_cursor: cursor });
      if (!cursor && !page.items.length) items.append(element("p", "This supplier has no published Water Can items."));
      for (const item of page.items) {
        if (quantityControls.has(item.id)) continue;
        const card = element("article");
        const description = item.variant ? `${item.name} · ${item.variant}` : item.name;
        const purchase = element("div", undefined, { className: "actions" });
        const stepper = element("div", undefined, { className: "quantity-stepper" });
        const quantity = element("output", undefined, { ariaLabel: `Quantity in cart for ${description}` });
        const change = delta => () => run(null, async () => {
          if (saving) return;
          const next = Math.max(0, (amounts().get(item.id) ?? 0) + delta);
          saving = true;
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
            updateQuantities();
          }
        });
        const remove = element("button", "−", { type: "button", ariaLabel: `Remove one ${description}`, onclick: change(-1) });
        const add = element("button", "+", { type: "button", ariaLabel: `Add one ${description}`, onclick: change(1) });
        quantityControls.set(item.id, { quantity, remove, add });
        stepper.append(remove, quantity, add);
        purchase.append(element("strong", money(item.price_minor, item.currency)), stepper);
        card.append(element("h3", description));
        if (item.description) card.append(element("p", item.description));
        card.append(purchase);
        items.append(card);
      }
      updateQuantities();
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

async function fixtureCart(target, zone, cartControl) {
  target.replaceChildren();
  const cart = await request(url(cartPath, { geo_zone_id: zone }));
  target.append(element("h2", "Fixture cart"));
  if (!cart.groups.length) {
    target.append(element("p", "Your fixture cart is empty."));
    return;
  }
  for (const group of cart.groups) {
    const section = element("section", undefined, { className: "panel", ariaLabel: group.provider_name });
    const items = element("ul");
    for (const row of group.lines) items.append(element("li", `${row.quantity} × ${row.name} · ${row.variant}`));
    section.append(element("h3", group.provider_name), items);
    target.append(section);
  }
  const place = action("Place fixture order", async () => {
    await request("/api/offering/v1/purchases", "POST", { geo_zone_id: zone });
    cartControl.textContent = cartLabel;
    target.replaceChildren(element("p", "Fixture order placed. Open the provider screen to fulfill it."));
  }, "");
  target.append(place);
}
