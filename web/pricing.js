import { action, announce, element, field, money, option, request, run, url } from "./workspace.js";

const pricingPath = "/api/provider/v1/offering/menu-pricing";
const zonitiesPath = "/api/provider/v1/offering/menu-zonities";

export function currencyScale(currency) {
  return 10 ** new Intl.NumberFormat("en-IN", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
}

function pricingDialog(title, opener) {
  const dialog = element("dialog", undefined, { ariaLabel: title });
  dialog.append(element("h3", title), action("Close", () => dialog.close()));
  dialog.addEventListener("close", () => {
    dialog.remove();
    opener.focus();
  });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

function renderRate(target, price, key, customer) {
  const form = element("form");
  const scale = currencyScale(price.currency);
  const value = field(form, `${customer ? "Adjustment per can" : "Price per can"} (${price.currency})`, "input", {
    type: "number", step: 1 / scale, required: true, value: price.amount_minor == null ? "" : price.amount_minor / scale
  });
  if (!customer) value.min = "0";
  const help = customer
    ? "Use a positive amount to add a charge or a negative amount for a discount. Applies to future Water Can orders for this customer in this currency."
    : `Supplier default is ${money(price.default_price_minor, price.currency)}. The Zonity price applies before any customer adjustment.`;
  form.append(element("p", help));
  const problem = element("p", undefined, { role: "alert" });
  const save = element("button", "Save rate", { type: "submit" });
  const controls = element("div", undefined, { className: "actions" });
  const clear = element("button", customer ? "Remove adjustment" : "Use supplier default", { type: "button", className: "secondary" });
  clear.onclick = () => run(clear, () => write(null), problem);
  clear.disabled = price.amount_minor == null;
  controls.append(save, clear);
  form.append(controls, problem);
  target.replaceChildren(form);

  async function write(amount) {
    await request(pricingPath, "PUT", { ...key, amount_minor: amount });
    value.value = amount == null ? "" : amount / scale;
    clear.disabled = amount == null;
    announce(amount == null ? "Standard pricing restored." : "Rate saved for future orders.");
    target.closest("dialog").close();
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

export async function editCustomerAdjustment(providerID, order, opener) {
  const key = { provider_id: providerID, order_id: order.id };
  const price = await request(url(pricingPath, key));
  const dialog = pricingDialog("Customer adjustment", opener);
  const rate = element("div");
  dialog.append(rate);
  renderRate(rate, price, key, true);
  rate.querySelector("input").focus();
}

export async function editZonityPrice(providerID, item, opener) {
  const dialog = pricingDialog(`Zonity price · ${item.name}${item.variant ? ` · ${item.variant}` : ""}`, opener);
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
      if (requestID === sequence) renderRate(rate, price, key, false);
    } catch (error) {
      if (requestID !== sequence) return;
      if (error.status !== 404) throw error;
      status.textContent = "This variant is not available for delivery in that Zonity.";
    }
  }, problem);
  search.focus();
  await run(submit, loadZones, problem);
}
