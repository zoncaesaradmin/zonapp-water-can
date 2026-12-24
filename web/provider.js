import { action, announce, element, field, link, money, option, request, run, url } from "./workspace.js";
import { currencyScale, editCustomerPricing, editOrderAdjustment, editZonityPrice } from "./pricing.js";
import { confirmDelivery, showKhata } from "./khata.js";

const providerContext = "/api/provider/v1/provider/me";
const commerce = "/api/provider/v1/offering";
const labels = {
  submitted: "Submitted", acknowledged: "Acknowledged", accepted: "Accepted",
  fulfilled: "Completed", declined: "Declined", cancelled: "Cancelled"
};
const transitions = {
  submitted: [["Accept order", "accepted"], ["Decline order", "declined"]],
  acknowledged: [["Accept order", "accepted"], ["Decline order", "declined"]],
  accepted: [["Complete delivery", "fulfilled"], ["Cancel order", "cancelled"]]
};

export async function providerScreen(content, offering, header, fixture) {
  const requested = new URLSearchParams(location.search).get("provider_id");
  let context;
  try {
    context = await request(url(providerContext, { provider_id: requested }));
  } catch (error) {
    if (!requested || (error.status !== 403 && error.status !== 404)) throw error;
    content.append(element("p", "This business is unavailable."), link("Open provider workspace", "/provider"));
    return;
  }

  const eligible = provider => provider.active && provider.provider_type === "external";
  const providers = context.providers.filter(eligible);
  if (!requested && !context.selected_provider_id && providers.length === 1) {
    context = await request(url(providerContext, { provider_id: providers[0].id }));
  }
  const selected = context.providers.find(provider => provider.id === context.selected_provider_id);
  if (requested && selected?.id !== requested) {
    content.append(element("p", "This business is unavailable."), link("Open provider workspace", "/provider"));
    return;
  }
  if (selected ? !eligible(selected) : !providers.length) {
    content.append(element("p", "Water Can is available to active external providers."),
      link("Open provider profile", url("/provider/profile", { provider_id: selected?.id })));
    return;
  }
  if (!selected) {
    if (fixture) content.append(element("p", "Select a business in your provider workspace, then open Water Can."));
    else location.replace(url("/provider/work", { offering }));
    return;
  }

  const scope = { provider_id: selected.id };
  if (!fixture) {
    location.replace(url("/provider/work", { ...scope, offering }));
    return;
  }
  header.setBack(url("/provider", scope));
  header.setContext(context.role, selected.name);
  if (providers.length > 1) {
    const navigation = element("nav", undefined, { className: "actions", ariaLabel: "Business navigation" });
    navigation.append(link("Switch business", "/provider", "action secondary"));
    content.append(navigation);
  }
  await businessWorkspace(content, selected.id, offering, context.role);
}

async function businessWorkspace(panel, provider, offering, role) {
  const canManage = role === "provider-admin";
  const canFulfill = canManage || role === "provider-operator";
  const query = { provider_id: provider, offering_slug: offering };
  const menu = element("section", undefined, { ariaLabel: "Water Can menu management" });
  const orders = element("section", undefined, { ariaLabel: "Water Can orders" });
  panel.append(menu, orders);
  const work = providerOrders(orders, query, canFulfill, canManage);
  await Promise.all([
    canManage ? providerMenu(menu, query, async () => (await work)()) : showMenuAccess(menu),
    work
  ]);
}

function variantPayload({ item, variant, price, currency }) {
  const code = currency.value.toUpperCase();
  const amount = Number(price.value) * currencyScale(code);
  const minor = Math.round(amount);
  if (minor > 1000000000 || Math.abs(minor - amount) > 0.000001) {
    throw new Error(`Enter a valid ${code} price for ${variant.value.trim()}.`);
  }
  return {
    ...(item ? { id: item.id, version: item.version } : {}),
    name: variant.value.trim(), price_minor: minor, currency: code
  };
}

function showMenuAccess(panel) {
  panel.append(element("p", "A provider administrator can edit and publish the menu."));
}

async function providerMenu(target, query, refreshOrders) {
  const header = element("h2", "Menu");
  const shortcuts = element("div", undefined, { className: "actions" });
  const editor = element("div");
  const list = element("div");
  let items = [];
  target.append(header, shortcuts, editor, list);
  const add = action("Add item", async () => editItem());
  const rates = action("Customer pricing", () => editCustomerPricing(query.provider_id, rates, refreshOrders));
  shortcuts.append(add, rates);

  async function load() {
    let cursor = "";
    const rows = [];
    do {
      const page = await request(url(commerce + "/menu-items", { ...query, cursor }));
      rows.push(...page.items);
      cursor = page.next_cursor;
    } while (cursor);
    items = rows;
    render();
  }

  function render() {
    list.replaceChildren();
    const products = new Map();
    for (const item of items) {
      if (!products.has(item.product_id)) products.set(item.product_id, []);
      products.get(item.product_id).push(item);
    }
    if (!products.size) list.append(element("p", "No Water Can menu items yet."));
    for (const variants of products.values()) {
      const [product] = variants;
      const card = element("article");
      card.append(element("h3", product.name));
      if (product.description) card.append(element("p", product.description));
      card.append(action("Edit item", async () => editItem(variants)));
      const remove = action("Delete item", async () => confirmDelete(product, remove));
      remove.setAttribute("aria-label", `Delete item ${product.name}`);
      card.append(remove);
      for (const item of variants) {
        const row = element("div", undefined, { className: "line" });
        row.append(element("div", `${item.variant} · ${money(item.price_minor, item.currency)} · ${item.published ? "Published" : "Draft"}`));
        const problem = element("p", "", { role: "alert" });
        const publish = action(item.published ? "Unpublish" : "Publish", async () => {
          const { id, product_id, version, name, description, variant, price_minor, currency, zonities } = item;
          const saved = await request(commerce + "/menu-items", "POST", {
            ...query, id, product_id, version, name, description, variant, price_minor, currency, zonities, published: !item.published
          });
          items = items.map(row => row.id === saved.id ? saved : row);
          render();
          announce(saved.published ? "Variant published." : "Variant unpublished.");
        }, "secondary", problem);
        publish.setAttribute("aria-label", `${item.published ? "Unpublish" : "Publish"} ${item.name} ${item.variant}`);
        const price = action("Zonity price", () => editZonityPrice(query.provider_id, item, price));
        price.ariaLabel = `Zonity price for ${item.name} · ${item.variant}`;
        row.append(price, publish);
        card.append(row, problem);
      }
      list.append(card);
    }
  }

  function confirmDelete(product, opener) {
    const title = element("h3", "Delete Water Can item?", { id: "delete-item-title" });
    const dialog = element("dialog");
    dialog.setAttribute("aria-labelledby", title.id);
    const error = element("p", "", { role: "alert" });
    const cancel = action("Cancel", async () => dialog.close());
    cancel.autofocus = true;
    const remove = action("Delete item", async () => {
      error.textContent = "";
      cancel.disabled = true;
      try {
        await request(commerce + "/menu-products", "DELETE", { ...query, product_id: product.product_id });
      } catch (failure) {
        error.textContent = failure.message;
        return;
      } finally {
        cancel.disabled = false;
      }
      items = items.filter(item => item.product_id !== product.product_id);
      render();
      dialog.close();
      announce("Menu item deleted.");
    });
    dialog.oncancel = event => {
      if (remove.disabled) event.preventDefault();
    };
    dialog.onclose = () => {
      dialog.remove();
      (opener.isConnected ? opener : add).focus();
    };
    const actions = element("div", undefined, { className: "actions" });
    actions.append(cancel, remove);
    dialog.append(title, element("p", `This deletes ${product.name} and all its variants.`), error, actions);
    target.append(dialog);
    dialog.showModal();
  }

  function editItem(current = []) {
    const initial = current[0];
    const form = element("form");
    const creationID = initial ? "" : [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, "0")).join("");
    form.append(element("h3", initial ? "Edit Water Can item" : "Add item"));
    const name = field(form, "Item name", "input", { required: true, maxLength: 160, value: initial?.name ?? "" });
    const description = field(form, "Description", "textarea", { maxLength: 2000, value: initial?.description ?? "" });
    const fieldset = element("fieldset", undefined, { className: "variants" });
    fieldset.append(element("legend", "Variants"));
    const variants = [];
    function addVariant(item) {
      const number = variants.length + 1;
      const row = element("div", undefined, { className: "variant-fields" });
      const variant = field(row, `Variant ${number} name`, "input", { required: true, maxLength: 80, value: item?.variant ?? "" });
      const price = field(row, `Variant ${number} price`, "input", {
        type: "number", required: true, step: "any", min: "0", value: item ? item.price_minor / currencyScale(item.currency) : ""
      });
      const currency = field(row, `Variant ${number} currency`, "input", {
        required: true, pattern: "[A-Za-z]{3}", maxLength: 3, value: item?.currency ?? "INR"
      });
      variants.push({ item, variant, price, currency });
      fieldset.append(row);
      if (!item && variants.length > 1) variant.focus();
    }
    if (current.length) current.forEach(addVariant);
    else addVariant();
    const controls = element("div", undefined, { className: "actions" });
    const save = element("button", "Save menu item", { type: "submit" });
    controls.append(save, action("Add variant", async () => addVariant()), action("Cancel", async () => {
      editor.replaceChildren();
      add.focus();
    }));
    const problem = element("p", "", { role: "alert" });
    form.append(fieldset, controls, problem);
    editor.replaceChildren(form);
    name.focus();
    form.onsubmit = event => {
      event.preventDefault();
      run(save, async () => {
        const saved = await request(commerce + "/menu-products", "POST", {
          ...query, ...(initial ? { product_id: initial.product_id } : { creation_id: creationID }),
          name: name.value.trim(), description: description.value.trim(),
          variants: variants.map(variantPayload)
        });
        items = [...items.filter(row => row.product_id !== saved.items[0].product_id), ...saved.items];
        editor.replaceChildren();
        render();
        announce("Menu item saved.");
        add.focus();
      }, problem);
    };
  }

  try {
    await load();
  } catch (error) {
    add.hidden = rates.hidden = true;
    list.append(element("p", error.status === 404 ? "Enable Water Can access for this business to edit its menu." : error.message),
      action("Retry menu", async () => { await load(); add.hidden = rates.hidden = false; }));
  }
}

async function providerOrders(target, query, canFulfill, canManage) {
  const orderHeading = element("h2", "Water Can orders", { tabIndex: -1 });
  target.append(orderHeading);
  if (!canFulfill) target.append(element("p", "A provider administrator or operator can update order status."));
  const status = field(target, "Order status", "select");
  option(status, "open", "Open orders");
  option(status, "", "All statuses");
  for (const [key, name] of Object.entries(labels)) option(status, key, name);
  const list = element("div");
  const navigation = element("div", undefined, { className: "actions" });
  const readProblem = element("p", "", { role: "alert" });
  target.append(list, readProblem, navigation);
  let sequence = 0;
  async function load(cursor = "") {
    const own = ++sequence;
    let page;
    try {
      page = await request(url(commerce + "/work", { ...query, status: status.value, cursor }));
    } catch (error) {
      if (own !== sequence) return;
      if (!cursor) list.querySelectorAll("button").forEach(button => { button.disabled = true; });
      navigation.replaceChildren(action("Retry orders", async () => {
        if (await load(cursor)) orderHeading.focus();
      }));
      readProblem.textContent = "Could not load orders. " + error.message;
      return false;
    }
    if (own !== sequence) return false;
    readProblem.textContent = "";
    if (!cursor) list.replaceChildren();
    if (!page.orders.length && !cursor) list.append(element("p", "No Water Can orders match this view."));
    for (const order of page.orders) {
      const card = element("article");
      const receipt = order.purchase_id || order.id;
      const orderStatus = element("p", labels[order.status] ?? order.status);
      card.append(element("h3", `Order ${receipt.slice(0, 8).toUpperCase()}`), orderStatus,
        element("strong", order.delivered_total_minor == null ? money(order.total_minor, order.currency)
          : `Delivery charge ${money(order.delivered_total_minor, order.currency)}`));
      if (order.fulfillment_details) card.append(element("p", order.fulfillment_details));
      const lines = element("ul");
      for (const line of order.lines) lines.append(element("li", line.delivered_quantity == null
        ? `${line.quantity} × ${line.offering_name}`
        : `${line.offering_name} · ${line.delivered_quantity} delivered · ${money(line.unit_price_minor, order.currency)} per can`));
      card.append(lines);
      if (order.empty_cans_returned != null) card.append(element("p", `Empty cans returned: ${order.empty_cans_returned}`));
      if (order.can_balance?.tracked) card.append(element("p", `Cans currently with customer: ${order.can_balance.cans_with_customer}`));
      const controls = element("div", undefined, { className: "actions" });
      const scope = { provider_id: query.provider_id, order_id: order.id };
      const khata = action("Customer khata", () => showKhata(khata, scope, canManage, order));
      controls.append(khata);
      if (canManage && Object.hasOwn(transitions, order.status)) {
        const adjustment = action("Customer adjustment", () => editOrderAdjustment(scope, adjustment, async () => {
          await load();
          [...list.querySelectorAll("button[data-adjustment-order]")]
            .find(button => button.dataset.adjustmentOrder === order.id)?.focus();
        }));
        adjustment.dataset.adjustmentOrder = order.id;
        controls.append(adjustment);
      }
      const problem = element("p", "", { role: "alert" });
      for (const [name, next] of (canFulfill ? transitions[order.status] : undefined) ?? []) {
        const save = async delivery => {
          await request(commerce + "/work", "PATCH", {
            ...scope, status: order.status, next_status: next, ...delivery
          });
          orderStatus.textContent = labels[next];
          controls.querySelectorAll("[data-transition]").forEach(control => control.remove());
          const loaded = await load();
          announce("Order status saved: " + labels[next] + ".", { visible: loaded && status.value === "open" && !Object.hasOwn(transitions, next) });
        };
        const button = action(name, () => next === "fulfilled" ? confirmDelivery(order, button, save, orderHeading) : save(), "secondary", problem);
        button.dataset.transition = "";
        controls.append(button);
      }
      card.append(controls, problem);
      list.append(card);
    }
    navigation.replaceChildren(action("Refresh orders", () => load()));
    if (page.next_cursor) navigation.append(action("More orders", () => load(page.next_cursor)));
    return true;
  }
  status.onchange = () => {
    list.replaceChildren();
    return run(null, () => load());
  };
  await load();
  return load;
}
