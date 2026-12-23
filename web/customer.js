import { action, element, field, link, money, option, request, run, url } from "./workspace.js";
import { showKhata } from "./khata.js";
import { workspaceBackDestination } from "./workspace-header/header.js";

const menusPath = "/api/offering/v1/menus";
const cartPath = "/api/offering/v1/cart";
const cartLabel = "Cart";
const membershipPriority = { resident: 0, non_resident: 1 };

function deliveryTimeZone() {
  try {
    const preferred = localStorage.getItem("zonited.member.time-zone");
    return preferred ? new Intl.DateTimeFormat(undefined, { timeZone: preferred }).resolvedOptions().timeZone : undefined;
  } catch {
    return undefined;
  }
}

function showDelivery(target, delivery) {
  target.hidden = !delivery;
  target.replaceChildren();
  if (!delivery) return;
  if (!delivery.windows.length) {
    target.append(element("p", delivery.state === "paused" ? "This supplier has paused new Water Can orders." : "No delivery window is available yet."));
    return;
  }
  const timeZone = deliveryTimeZone();
  const localDate = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", timeZone });
  const localTime = new Intl.DateTimeFormat(undefined, { timeStyle: "short", timeZone });
  const heading = element("h3", undefined, { className: "delivery-slots-heading" });
  heading.append(document.querySelector("#delivery-slots-icon").content.cloneNode(true), "Delivery slots");
  const list = element("ol", undefined, { className: "delivery-slots", role: "list" });
  for (const [index, window] of delivery.windows.slice(0, 3).entries()) {
    const start = new Date(window.start);
    const end = new Date(window.end);
    const startDay = localDate.format(start);
    const endDay = localDate.format(end);
    const date = element("time", undefined, { className: "delivery-slot-date", dateTime: window.start });
    date.append(element("span", startDay, { className: "sr-only" }));
    const calendar = element("span", undefined, { className: "delivery-slot-calendar", ariaHidden: "true" });
    const parts = Object.fromEntries(localDate.formatToParts(start).map(part => [part.type, part.value]));
    calendar.append(element("span", parts.weekday), element("strong", parts.day), element("span", parts.month));
    date.append(calendar);

    const slot = element("li", undefined, { className: index === 0 ? "delivery-slot delivery-slot--next" : "delivery-slot" });
    const details = element("div", undefined, { className: "delivery-slot-details" });
    if (index === 0) details.append(element("span", "Next delivery", { className: "delivery-slot-next" }));
    const hours = startDay === endDay
      ? localTime.formatRange(start, end)
      : `${localTime.format(start)} – ${endDay}, ${localTime.format(end)}`;
    details.append(element("strong", hours, { className: "delivery-slot-hours" }));
    if (index === 0) {
      const cutoff = new Date(start.getTime() - 3600_000);
      const cutoffDay = localDate.format(cutoff);
      const orderBy = cutoffDay === startDay ? localTime.format(cutoff) : `${cutoffDay}, ${localTime.format(cutoff)}`;
      const deadline = element("span", undefined, { className: "delivery-slot-cutoff" });
      deadline.append(document.querySelector("#delivery-cutoff-icon").content.cloneNode(true), `Order by ${orderBy}`);
      details.append(deadline);
    }
    slot.append(date, details);
    list.append(slot);
  }
  target.append(heading, list);
}

export async function customerScreen(content, offering, fixture, cartShortcut, header) {
  const { memberships } = await request("/api/app/v1/onboarding/memberships");
  const back = workspaceBackDestination({
    "/app": "Back to dashboard",
    "/app/": "Back to dashboard",
    "/app/offerings": "Back to Explore",
    "/app/offerings/": "Back to Explore",
    [`/app/offerings/${offering}`]: "Back to details"
  }, { href: "/app/offerings", label: "Back to Explore" });
  const khata = action("My khata", () => showKhata(khata));
  const shortcuts = element("div", undefined, { className: "actions" });
  shortcuts.append(khata);
  content.append(shortcuts);
  if (!memberships.length) {
    header.setPrevious(back);
    content.append(element("p", "Join a Zonity to see which suppliers deliver there."), link("Find a Zonity", "/app/discover"));
    return;
  }
  const orderedMemberships = [...memberships].sort((first, second) =>
    (membershipPriority[first.membership_type] ?? 2) - (membershipPriority[second.membership_type] ?? 2)
  );
  const preferred = new URLSearchParams(location.search).get("zone_id");
  const zoneID = memberships.find(member => member.zone_id === preferred)?.zone_id ?? orderedMemberships[0].zone_id;
  const parent = new URL(back.href, location.origin);
  if (parent.pathname.startsWith("/app/offerings") && !parent.searchParams.has("zone_id") && memberships.length > 1) {
    parent.searchParams.set("zone_id", zoneID);
  }
  const shelf = element("section", undefined, { ariaLabel: "Available suppliers" });
  content.append(shelf);
  await showSuppliers(shelf, zoneID, offering, fixture, cartShortcut, header, { ...back, href: parent.href });
}

async function showSuppliers(shelf, zoneID, offering, fixture, cartShortcut, header, shoppingBack) {
  const suppliers = element("div");
  const selection = element("section", undefined, { ariaLabel: "Water Can menu" });
  let refreshPrices;
  let restoreCart = loadCart;
  let cartWrites = 0;
  let selectedSupplier;
  let fixtureCartOpen = false;
  let cartOpener;
  let backControl = header.setPrevious(shoppingBack);
  const shoppingURL = new URL(location.href);
  const requestedSupplier = shoppingURL.searchParams.get("supplier_id");
  const requestedCheckout = shoppingURL.searchParams.get("checkout_id");
  const checkoutID = /^[0-9a-f]{32}$/.test(requestedCheckout ?? "") ? requestedCheckout
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
  const cartHref = url("/app/cart", { zone_id: zoneID, source: "water-can", checkout_id: checkoutID });
  const cartActions = element("div", undefined, { className: "cart-actions", hidden: true });
  const cartControl = fixture
    ? action("", () => openFixtureCart(cartControl), "cart-control")
    : link("", cartHref, "cart-control");
  const viewCart = fixture ? action("View cart", () => openFixtureCart(viewCart), "action") : link("View cart", cartHref, "action");
  const checkoutControls = [cartControl, viewCart];
  for (const control of checkoutControls) {
    control.addEventListener("click", event => {
      if (cartWrites > 0) {
        event.preventDefault();
        event.stopImmediatePropagation();
      } else if (!fixture && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
        history.replaceState({ ...history.state, waterCanCartReturn: { scroll: window.scrollY, pageAction: control === viewCart } }, "");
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
    if (cartWrites === 0) void restoreCart().then(restoreShoppingPosition).catch(() => {});
  });

  function restoreShoppingPosition() {
    const previous = history.state?.waterCanCartReturn;
    if (!previous || !shelf.isConnected) return;
    history.replaceState({ ...history.state, waterCanCartReturn: null }, "");
    window.scrollTo(0, previous.scroll);
    (previous.pageAction && !cartActions.hidden ? viewCart : cartControl).focus({ preventScroll: true });
  }

  function rememberSupplier(id) {
    if (fixture) return;
    shoppingURL.searchParams.set("zone_id", zoneID);
    shoppingURL.searchParams.set("checkout_id", checkoutID);
    if (id) shoppingURL.searchParams.set("supplier_id", id);
    else shoppingURL.searchParams.delete("supplier_id");
    history.replaceState(history.state, "", shoppingURL);
    cartControl.href = viewCart.href = url("/app/cart", {
      zone_id: zoneID, source: "water-can", checkout_id: checkoutID, supplier_id: id
    });
  }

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
    if (!fixtureCartOpen) backControl.ariaDisabled = cartWrites > 0 ? "true" : null;
  }

  function showShoppingBack() {
    backControl = header.setPrevious(shoppingBack);
    updateCheckoutControls();
  }

  async function renderFixtureCart() {
    fixtureCartOpen = true;
    header.setPrevious({ label: "Back to Water Can", onBack: () => history.back() });
    const cart = element("div");
    selection.replaceChildren(cart);
    restoreCart = loadCart;
    cartActions.hidden = true;
    await fixtureCart(cart, zoneID, loadCart, setCartCount);
    if (cart.isConnected) cartActions.hidden = true;
  }

  function openFixtureCart(opener) {
    cartOpener = opener;
    if (!history.state?.waterCanFixtureCart) history.pushState({ ...history.state, waterCanFixtureCart: true }, "");
    return renderFixtureCart();
  }

  async function showItems(id, name) {
    selectedSupplier = { id, name };
    rememberSupplier(id);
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
    const delivery = element("section", undefined, { className: "panel", ariaLabel: "Delivery slots" });
    delivery.hidden = true;
    menu.append(heading, delivery);
    const items = element("div");
    const controls = element("div", undefined, { className: "actions" });
    menu.append(items, controls);
    const cards = new Map();
    const loadedPages = new Set();
    const amounts = () => new Map(cart.lines.map(line => [line.id, line.quantity]));
    let saving = false;
    let refreshing = false;
    let cartStale = false;

    function updateQuantities() {
      const quantities = amounts();
      for (const [id, { quantity, remove, add }] of cards) {
        const count = quantities.get(id) ?? 0;
        if (quantity.value !== String(count)) quantity.value = count;
        remove.disabled = count === 0;
        remove.ariaDisabled = String(saving || cartStale);
        add.ariaDisabled = String(saving || cartStale);
      }
    }

    restoreCart = async () => {
      const latest = await loadCart();
      if (menu.isConnected && !saving) {
        cart = latest;
        cartStale = false;
        for (const { retry, problem } of cards.values()) {
          if (retry.hidden) continue;
          retry.hidden = true;
          problem.textContent = "";
        }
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
      if (!cursor) showDelivery(delivery, page.menus.find(supplier => supplier.provider_id === id)?.water_delivery);
      if (!cursor && !page.items.length) items.append(element("p", "This supplier has no published Water Can items."));
      for (const item of page.items) {
        if (cards.has(item.id)) continue;
        const card = element("article");
        const description = item.variant ? `${item.name} · ${item.variant}` : item.name;
        const purchase = element("div", undefined, { className: "actions" });
        const stepper = element("div", undefined, { className: "quantity-stepper" });
        const quantity = element("output", undefined, { ariaLabel: `Quantity in cart for ${description}` });
        const problem = element("p", "", { role: "alert" });
        const retry = action("Retry cart", async () => {
          await restoreCart();
          add.focus();
        }, "secondary", problem);
        retry.hidden = true;
        const change = delta => () => {
          if (saving || cartStale) return;
          return run(null, async () => {
            const next = Math.max(0, (amounts().get(item.id) ?? 0) + delta);
            saving = true;
            cartWrites += 1;
            updateCheckoutControls();
            updateQuantities();
            try {
              let conflict = false;
              try {
                await request(cartPath, "PUT", { geo_zone_id: zoneID, item_id: item.id, quantity: next, version: cart.version });
              } catch (error) {
                if (error.status !== 409) throw error;
                conflict = true;
              }
              if (!conflict) {
                const lines = cart.lines.filter(line => line.id !== item.id);
                if (next > 0) lines.push({ ...item, quantity: next });
                cart = { ...cart, lines };
                setCartCount(lines.reduce((count, row) => count + row.quantity, 0));
              }
              try {
                cart = await loadCart();
              } catch {
                cartStale = true;
                retry.hidden = false;
                throw new Error(conflict ? "The cart changed. Refresh it before trying again." : "Quantity updated. Refresh the cart to keep editing.");
              }
              if (conflict) throw new Error("The cart changed. Review the latest quantity and try again.");
            } finally {
              saving = false;
              cartWrites -= 1;
              updateCheckoutControls();
              updateQuantities();
            }
          }, problem);
        };
        const remove = element("button", "−", { type: "button", ariaLabel: `Remove one ${description}`, onclick: change(-1) });
        const add = element("button", "+", { type: "button", ariaLabel: `Add one ${description}`, onclick: change(1) });
        const price = element("strong");
        const detail = element("p");
        cards.set(item.id, { quantity, remove, add, price, detail, retry, problem });
        stepper.append(remove, quantity, add);
        purchase.append(price, stepper);
        card.append(element("h3", description));
        if (item.description) card.append(element("p", item.description));
        card.append(purchase, detail, problem, retry);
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
        const [firstPage] = pages;
        if (firstPage) showDelivery(delivery, firstPage.menus.find(supplier => supplier.provider_id === id)?.water_delivery);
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

  if (fixture && history.state?.waterCanFixtureCart) {
    history.replaceState({ ...history.state, waterCanFixtureCart: false }, "");
  }
  if (fixture) window.addEventListener("popstate", () => {
    if (!shelf.isConnected) return;
    if (history.state?.waterCanFixtureCart) {
      void run(null, renderFixtureCart);
    } else if (fixtureCartOpen) {
      fixtureCartOpen = false;
      showShoppingBack();
      void run(null, async () => {
        if (selectedSupplier) await showItems(selectedSupplier.id, selectedSupplier.name);
        else {
          selection.replaceChildren();
          await loadCart();
        }
        cartOpener?.focus();
      });
    }
  });
  const first = await queryMenus({});
  if (first.menus.length === 1 && !first.next_cursor) {
    const [supplier] = first.menus;
    await showItems(supplier.provider_id, supplier.provider_name);
    restoreShoppingPosition();
    return;
  }
  // An existing cart is available before a supplier is selected.
  await loadCart().catch(() => {});
  rememberSupplier();
  if (!first.menus.length) {
    suppliers.append(element("p", "No suppliers serve Water Can in this Zonity yet."));
    restoreShoppingPosition();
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
  if (requestedSupplier && !choices.has(requestedSupplier) && first.next_cursor && !fixture) {
    append(await queryMenus({ provider_id: requestedSupplier }));
  }
  if (choices.has(requestedSupplier)) {
    picker.value = requestedSupplier;
    await showItems(requestedSupplier, choices.get(requestedSupplier));
  }
  picker.onchange = () => run(null, () => {
    if (fixtureCartOpen && history.state?.waterCanFixtureCart) {
      fixtureCartOpen = false;
      showShoppingBack();
      history.replaceState({ ...history.state, waterCanFixtureCart: false }, "");
    }
    if (picker.value) return showItems(picker.value, choices.get(picker.value));
    selectedSupplier = undefined;
    rememberSupplier();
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
  restoreShoppingPosition();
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
