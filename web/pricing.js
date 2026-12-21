import { announce, element, field, money, option, request, run, url, workspaceDialog } from "./workspace.js";

const pricingPath = "/api/provider/v1/offering/menu-pricing";
const customersPath = "/api/provider/v1/offering/pricing-customers";
const zonitiesPath = "/api/provider/v1/offering/menu-zonities";

export function currencyScale(currency) {
  return 10 ** new Intl.NumberFormat("en-IN", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
}


function renderRate(target, price, key, customer) {
  const form = element("form");
  const dialog = target.closest("dialog");
  const scale = currencyScale(price.currency);
  const value = field(form, `${customer ? "Adjustment per can" : "Price per can"} (${price.currency})`, "input", {
    type: "number", step: customer ? 1 : 1 / scale, required: true,
    value: price.amount_minor == null && !customer ? "" : (price.amount_minor ?? 0) / scale
  });
  if (customer) {
    value.defaultValue = value.value;
    value.oninput = () => {
      // Use the edited amount as the step base so each step keeps its fractional part.
      value.defaultValue = value.value;
    };
  } else {
    value.min = "0";
  }
  const help = customer
    ? "This adjustment applies to open and future orders. Use a positive amount for a surcharge, a negative amount for a discount, or zero for standard pricing."
    : `Supplier default is ${money(price.default_price_minor, price.currency)}. The Zonity price applies before any customer adjustment.`;
  form.append(element("p", help));
  const problem = element("p", undefined, { role: "alert" });
  const save = element("button", "Save rate", { type: "submit" });
  const controls = element("div", undefined, { className: "actions" });
  const clear = element("button", customer ? "Remove adjustment" : "Use supplier default", { type: "button", className: "secondary" });
  const canClear = price.amount_minor != null && (!customer || price.amount_minor !== 0);
  clear.onclick = () => run(clear, () => write(null), problem);
  clear.disabled = !canClear;
  controls.append(save, clear);
  form.append(controls, problem);
  target.replaceChildren(form);

  async function write(amount) {
    value.disabled = save.disabled = clear.disabled = true;
    customer?.setSaving(true);
    try {
      await request(pricingPath, "PUT", { ...key, amount_minor: amount });
      if (customer) customer.onSaved(amount);
      else announce(amount == null ? "Standard pricing restored." : "Rate saved for future orders.");
      dialog.close();
    } finally {
      value.disabled = save.disabled = false;
      clear.disabled = !canClear;
      customer?.setSaving(false);
    }
  }

  form.onsubmit = event => {
    event.preventDefault();
    return run(save, async () => {
      const scaled = Number(value.value) * scale;
      const amount = Math.round(scaled);
      if (!Number.isSafeInteger(amount) || Math.abs(amount - scaled) > 0.00001 || Math.abs(amount) > 1_000_000_000) {
        throw new Error("Enter a valid amount per can.");
      }
      await write(customer && amount === 0 ? null : amount);
    }, problem);
  };
}

export async function editCustomerPricing(providerID, opener, onSaved) {
  const dialog = workspaceDialog("Customer pricing", opener);
  const form = element("form");
  const reference = field(form, "Find by order number", "input", { type: "search", maxLength: 38 });
  const search = element("button", "Search", { type: "submit" });
  form.append(search);
  const selection = element("div");
  const picker = field(selection, "Customer", "select");
  const problem = element("p", undefined, { role: "alert" });
  const notice = element("p", undefined, { role: "status" });
  const rate = element("div");
  const close = dialog.querySelector(".dialog-header button");
  dialog.addEventListener("cancel", event => {
    if (close.disabled) event.preventDefault();
  });
  dialog.append(form, selection, notice, problem, rate);
  let customers = [];
  let sequence = 0;
  async function load() {
    ++sequence;
    picker.replaceChildren();
    picker.disabled = true;
    rate.replaceChildren();
    notice.textContent = "";
    const list = await request(url(customersPath, { provider_id: providerID, order_ref: reference.value.trim() }));
    customers = list.customers;
    option(picker, "", "Choose a customer");
    for (const customer of customers) {
      option(picker, customer.order_id, `Order ${customer.order_reference.slice(0, 8).toUpperCase()} · ${customer.currency}`);
    }
    picker.disabled = !customers.length;
    if (!customers.length) notice.textContent = reference.value.trim()
      ? "No Water Can customer matched that order number." : "Customers appear here after their first Water Can order.";
  }
  form.onsubmit = event => {
    event.preventDefault();
    return run(search, load, problem);
  };
  picker.onchange = () => run(null, async () => {
    const requestID = ++sequence;
    rate.replaceChildren();
    const selected = customers.find(customer => customer.order_id === picker.value);
    if (!selected) return;
    const key = { provider_id: providerID, order_id: selected.order_id };
    const price = await request(url(pricingPath, key));
    if (requestID !== sequence) return;
    renderRate(rate, price, key, {
      setSaving(pending) {
        reference.disabled = search.disabled = picker.disabled = close.disabled = pending;
      },
      onSaved(amount) {
        const orderReference = selected.order_reference.slice(0, 8).toUpperCase();
        const change = amount === null ? "Standard pricing restored"
          : `${money(Math.abs(amount), price.currency)} ${amount < 0 ? "discount" : "surcharge"} per can saved`;
        onSaved(`Order ${orderReference} · ${change} for open and future orders.`);
      }
    });
    if (selected.fulfillment_details) rate.prepend(element("p", selected.fulfillment_details));
  }, problem);
  await run(search, load, problem);
  reference.focus();
}

export async function editZonityPrice(providerID, item, opener) {
  const dialog = workspaceDialog(`Zonity price · ${item.name}${item.variant ? ` · ${item.variant}` : ""}`, opener);
  const searchForm = element("form");
  const search = field(searchForm, "Find a Zonity", "input", { type: "search", maxLength: 120 });
  const submit = element("button", "Search", { type: "submit" });
  searchForm.append(submit);
  const selection = element("div");
  const picker = field(selection, "Zonity", "select");
  const notice = element("p", "Choose a Zonity served by this variant.");
  const status = element("p", undefined, { role: "status" });
  const problem = element("p", undefined, { role: "alert" });
  const rate = element("div");
  dialog.append(notice, searchForm, selection, status, problem, rate);
  let sequence = 0;

  async function loadZones() {
    ++sequence;
    rate.replaceChildren();
    picker.replaceChildren();
    picker.disabled = true;
    const { zonities, total } = await request(url(zonitiesPath, { provider_id: providerID, q: search.value.trim() }));
    option(picker, "", "Choose a Zonity");
    for (const zone of zonities) option(picker, zone.id, zone.name);
    picker.disabled = !zonities.length;
    status.textContent = !zonities.length ? "No matching Zonities." : total > zonities.length ? "Refine your search to find other Zonities." : "";
  }

  searchForm.onsubmit = event => {
    event.preventDefault();
    return run(submit, loadZones, problem);
  };
  picker.onchange = () => run(null, async () => {
    const requestID = ++sequence;
    rate.replaceChildren();
    status.textContent = "";
    if (!picker.value) return;
    const key = { provider_id: providerID, item_id: item.id, geo_zone_id: picker.value };
    try {
      const price = await request(url(pricingPath, key));
      if (requestID === sequence) renderRate(rate, price, key);
    } catch (error) {
      if (requestID !== sequence) return;
      if (error.status !== 404) throw error;
      status.textContent = "This variant is not available for delivery in that Zonity.";
    }
  }, problem);
  search.focus();
  await run(submit, loadZones, problem);
}
