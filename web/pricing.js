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
      if (customer) void customer.onSaved();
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
  const picker = field(dialog, "Customer", "select", { disabled: true });
  option(picker, "", "Choose a customer");
  const problem = element("p", undefined, { role: "alert" });
  const notice = element("p", undefined, { role: "status" });
  const retry = element("button", "Retry customers", { type: "button", className: "secondary", hidden: true });
  const rate = element("div");
  const close = dialog.querySelector(".dialog-header button");
  dialog.addEventListener("cancel", event => {
    if (close.disabled) event.preventDefault();
  });
  dialog.append(notice, problem, retry, rate);
  let customers = [];
  let sequence = 0;
  async function load() {
    notice.textContent = "Loading customers…";
    try {
      const list = await request(url(customersPath, { provider_id: providerID }));
      customers = list.customers;
    } catch (error) {
      notice.textContent = "";
      retry.hidden = false;
      throw error;
    }
    for (const customer of customers) {
      option(picker, customer.order_id, `Order ${customer.order_reference.slice(0, 8).toUpperCase()} · ${customer.currency}`);
    }
    picker.disabled = !customers.length;
    retry.hidden = true;
    notice.textContent = customers.length ? "" : "Customers appear here after their first Water Can order.";
  }
  retry.onclick = () => run(retry, load, problem);
  picker.onchange = () => run(null, async () => {
    const requestID = ++sequence;
    rate.replaceChildren();
    const selected = customers.find(customer => customer.order_id === picker.value);
    if (!selected) return;
    const key = { provider_id: providerID, order_id: selected.order_id };
    const price = await request(url(pricingPath, key));
    if (!dialog.open || requestID !== sequence) return;
    renderRate(rate, price, key, {
      setSaving(pending) {
        picker.disabled = close.disabled = pending;
      },
      onSaved
    });
    if (selected.fulfillment_details) rate.prepend(element("p", selected.fulfillment_details));
  }, problem);
  await run(null, load, problem);
}

export async function editOrderAdjustment(scope, opener, onSaved) {
  const dialog = workspaceDialog("Customer adjustment", opener);
  const close = dialog.querySelector(".dialog-header button");
  const problem = element("p", undefined, { role: "alert" });
  const retry = element("button", "Retry customer adjustment", { type: "button", className: "secondary", hidden: true });
  const rate = element("div");
  dialog.append(problem, retry, rate);
  dialog.addEventListener("cancel", event => {
    if (close.disabled) event.preventDefault();
  });
  async function load() {
    retry.hidden = true;
    await run(null, async () => {
      const price = await request(url(pricingPath, scope));
      if (dialog.open) renderRate(rate, price, scope, { setSaving: pending => { close.disabled = pending; }, onSaved });
    }, problem);
    retry.hidden = !problem.textContent;
  }
  retry.onclick = load;
  await load();
}

export async function editZonityPrice(providerID, item, opener) {
  const dialog = workspaceDialog(`Zonity price · ${item.name}${item.variant ? ` · ${item.variant}` : ""}`, opener);
  const picker = element("div", undefined, { className: "zonity-picker" });
  const choices = element("div", undefined, { className: "zonity-choice-list", ariaLabel: "Nearby Zonities", role: "group" });
  const status = element("p", undefined, { role: "status" });
  const problem = element("p", undefined, { role: "alert" });
  const more = element("button", "More Zonities", { type: "button", className: "secondary", hidden: true });
  const back = element("button", "Back to Zonities", { type: "button", className: "secondary", hidden: true });
  const rate = element("div");
  const selectedName = element("h4", "", { tabIndex: -1, hidden: true });
  picker.append(choices, more);
  dialog.append(picker, back, selectedName, status, problem, rate);
  let offset = 0;
  let currentChoice;

  back.onclick = () => {
    back.hidden = selectedName.hidden = true;
    rate.replaceChildren();
    picker.hidden = false;
    problem.textContent = "";
    currentChoice?.focus();
  };

  async function loadZones() {
    const { zonities, total } = await request(url(zonitiesPath, { provider_id: providerID, item_id: item.id, offset }));
    if (!dialog.open) return;
    for (const zone of zonities) {
      const button = element("button", zone.name, { type: "button", className: "secondary zonity-choice-button" });
      if (zone.distance_km !== undefined) button.append(element("small", zone.distance_km.toFixed(1) + " km"));
      button.onclick = () => run(button, async () => {
        const key = { provider_id: providerID, item_id: item.id, geo_zone_id: zone.id };
        const price = await request(url(pricingPath, key));
        if (!dialog.open) return;
        currentChoice = button;
        picker.hidden = true;
        back.hidden = selectedName.hidden = false;
        selectedName.textContent = zone.name;
        renderRate(rate, price, key);
        selectedName.focus();
      }, problem);
      choices.append(button);
    }
    offset += zonities.length;
    more.hidden = offset >= total;
    if (!offset) status.textContent = "No nearby Zonities.";
  }
  more.onclick = () => run(more, loadZones, problem);
  if (!await run(null, loadZones, problem) && dialog.open) {
    more.hidden = false;
    more.textContent = "Retry Zonities";
    more.onclick = async () => {
      if (await run(more, loadZones, problem)) {
        more.textContent = "More Zonities";
        more.onclick = () => run(more, loadZones, problem);
      }
    };
  }
}
