import { element, field, money, option, request, run, url, workspaceDialog } from "./workspace.js";
import { currencyScale } from "./pricing.js";

const providerPath = "/api/provider/v1/offering/water-khata";
const customerPath = "/api/offering/v1/water-khata";
export const maxWaterDeliveryQuantity = 1000;

export function confirmDelivery(order, opener, saveDelivery, fallback) {
  const dialog = workspaceDialog("Confirm delivery", opener);
  const form = element("form");
  form.append(element("p", "Enter the final quantity delivered for each item. Enter 0 for any undelivered item."));
  const counts = order.lines.map(line => field(form, `${line.offering_name} (${line.quantity} ordered)`, "input", {
    type: "number", required: true, step: "1", min: "0", max: maxWaterDeliveryQuantity, value: String(line.quantity)
  }));
  const tracking = order.can_balance?.tracked ?? false;
  const opening = tracking ? null : field(form, "Cans already with customer (opening count)", "input", {
    type: "number", required: true, step: "1", min: "0", max: "50000", value: "0"
  });
  if (tracking) form.append(element("p", `Cans already with customer: ${order.can_balance.cans_with_customer}`));
  const returned = field(form, "Empty cans returned", "input", { type: "number", required: true, step: "1", min: "0", max: "50000" });
  const projected = element("output", undefined, { hidden: true });
  form.append(projected);
  const charge = element("output", undefined, { hidden: true });
  const problem = element("p", undefined, { role: "alert" });
  const save = element("button", "Confirm delivery", { type: "submit" });
  form.append(charge, save, problem);
  const deliveredCans = () => counts.reduce((total, input) => total + input.valueAsNumber, 0);
  const heldCans = () => tracking ? order.can_balance.cans_with_customer : opening.valueAsNumber;
  let returnedEdited = false;
  function updateTotals() {
    const complete = counts.every(input => input.validity.valid);
    const amount = counts.reduce((total, input, index) => total + input.valueAsNumber * order.lines[index].unit_price_minor, 0);
    charge.hidden = !complete || !Number.isSafeInteger(amount);
    if (!charge.hidden) charge.textContent = `Final delivery charge ${money(amount, order.currency)}`;
    const held = heldCans(), delivered = deliveredCans();
    if (!returnedEdited) returned.value = complete ? String(delivered) : "";
    const empty = returned.valueAsNumber;
    returned.max = String(Number.isFinite(held + delivered) ? Math.min(50000, held + delivered) : 50000);
    projected.hidden = !complete || !Number.isSafeInteger(held + delivered - empty) || !returned.validity.valid || (opening && !opening.validity.valid);
    if (!projected.hidden) projected.textContent = `Cans with customer after delivery: ${held + delivered - empty}`;
    problem.textContent = "";
  }
  form.addEventListener("input", event => {
    if (event.target === returned) returnedEdited = true;
    updateTotals();
  });
  updateTotals();
  dialog.append(form);
  counts[0]?.focus();
  const close = dialog.querySelector(".dialog-header button");
  dialog.addEventListener("cancel", event => {
    if (save.disabled) event.preventDefault();
  });
  dialog.addEventListener("close", () => {
    if (!opener.isConnected) fallback.focus();
  });
  form.onsubmit = event => {
    event.preventDefault();
    return run(save, async () => {
      const lines = order.lines.map((line, index) => ({ line_number: line.line_number, quantity: counts[index].valueAsNumber }));
      if (!lines.some(line => line.quantity > 0)) throw new Error("Enter at least one delivered can.");
      if (!Number.isSafeInteger(returned.valueAsNumber) || returned.valueAsNumber > heldCans() + deliveredCans()) {
        throw new Error("Enter the number of empty cans actually returned, including zero if none.");
      }
      close.disabled = true;
      try {
        await saveDelivery({ delivered_lines: lines, empty_cans_returned: returned.valueAsNumber,
          ...(tracking ? {} : { opening_cans: heldCans() }) });
        dialog.close();
      } finally {
        close.disabled = false;
      }
    }, problem);
  };
}

export async function showKhata(opener, scope, canManage, order) {
  const path = scope ? providerPath : customerPath;
  const load = month => request(url(path, { ...scope, month }));
  const initial = await load();
  const dialog = workspaceDialog(scope ? "Customer khata" : "My khata", opener);
  const periodForm = element("form", undefined, { className: "khata-period" });
  const period = field(periodForm, "Month", "select");
  // Keep month selection usable on browsers without a native month input.
  const label = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
  const monthName = new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" });
  const currentYear = Number(initial.current_month.slice(0, 4));
  const year = field(periodForm, "Year", "input", {
    type: "number", required: true, min: "1", max: currentYear, step: "1", value: currentYear
  });
  const status = element("p", undefined, { role: "status" });
  const problem = element("p", undefined, { role: "alert" });
  const retry = element("button", "Retry statement", { type: "button", className: "secondary", hidden: true });
  const content = element("div");
  if (order) {
    const receipt = order.purchase_id || order.id;
    dialog.append(element("p", `Order ${receipt.slice(0, 8).toUpperCase()}`));
    if (order.fulfillment_details) dialog.append(element("p", order.fulfillment_details));
  }
  dialog.append(periodForm, status, problem, retry, content);
  let selected = initial.month;
  let requestNumber = 0;
  let savePending = false;
  const close = dialog.querySelector(".dialog-header button");
  dialog.addEventListener("cancel", event => {
    if (savePending) event.preventDefault();
  });

  function setMonths(month) {
    year.value = Number(month.slice(0, 4));
    period.replaceChildren();
    const count = year.valueAsNumber === currentYear ? Number(initial.current_month.slice(5)) : 12;
    for (let index = count; index >= 1; index--) {
      const value = String(index).padStart(2, "0");
      option(period, value, monthName.format(new Date(`2000-${value}-01T00:00:00Z`)));
    }
    period.value = month.slice(5);
  }
  function selectPeriod() {
    if (savePending) return;
    if (!year.reportValidity()) {
      period.value = selected.slice(5);
      return;
    }
    const selectedYear = String(year.valueAsNumber).padStart(4, "0");
    const month = selectedYear === initial.current_month.slice(0, 4) && period.value > initial.current_month.slice(5)
      ? initial.current_month.slice(5) : period.value;
    const next = `${selectedYear}-${month}`;
    if (selectedYear !== selected.slice(0, 4)) setMonths(next);
    if (next !== selected) void loadPeriod(next);
  }
  period.onchange = year.onchange = selectPeriod;
  periodForm.onsubmit = event => {
    event.preventDefault();
    selectPeriod();
  };
  retry.onclick = () => {
    period.focus();
    void loadPeriod(selected);
  };

  async function loadPeriod(month) {
    selected = month;
    const sequence = ++requestNumber;
    status.textContent = "Loading statement…";
    problem.textContent = "";
    retry.hidden = true;
    content.replaceChildren();
    try {
      const statement = await load(month);
      if (dialog.open && sequence === requestNumber) render(statement);
    } catch (error) {
      if (dialog.open && sequence === requestNumber) {
        problem.textContent = error.message;
        retry.hidden = false;
      }
    } finally {
      if (sequence === requestNumber) status.textContent = "";
    }
  }

  function render(statement) {
    const monthLabel = label.format(new Date(`${statement.month}-01T00:00:00Z`));
    content.replaceChildren(element("h4", monthLabel));
    const inventories = new Map((statement.can_inventory ?? []).map(inventory => [inventory.provider_id, inventory]));
    const providers = new Map(statement.accounts.map(account => [account.provider_id, account.provider_name]));
    for (const inventory of inventories.values()) {
      if (!providers.has(inventory.provider_id)) providers.set(inventory.provider_id, inventory.provider_name);
    }
    if (!providers.size) content.append(element("p", "No Water Can khata activity for this period."));
    for (const [providerID, providerName] of providers) {
      const card = element("section", undefined, { className: "panel" });
      card.append(element("h4", providerName || "Supplier"));
      const accounts = statement.accounts.filter(account => account.provider_id === providerID);
      for (const account of accounts) {
        const display = amount => money(amount, account.currency);
        const rows = element("dl", undefined, { className: "khata-totals khata-money-totals" });
        for (const [name, value] of [
          ["Cans delivered", String(account.cans)], ["Opening balance", display(account.opening_minor)],
          ["Monthly demand", display(account.charges_minor)], ["Payments recorded", display(account.payments_minor)],
          ["Balance due", display(account.balance_minor)]
        ]) rows.append(element("dt", name), element("dd", value));
        card.append(rows);
        if(statement.payments_enabled && !scope && account.currency === "INR" && account.balance_minor>0 && statement.month===statement.current_month){
          const pay=element("button","Pay now",{type:"button"});pay.onclick=()=>run(pay,async()=>{const context=await request(customerPath+"/payment-context","POST",{provider_id:account.provider_id,currency:account.currency});location.assign(`/app/payments?context_id=${encodeURIComponent(context.id)}`);},problem);card.append(pay);
        }
      }
      if (!accounts.length) card.append(element("p", "No monthly charges or outstanding payment balance."));

      const inventory = inventories.get(providerID);
      card.append(element("h5", "Can balance"));
      if (inventory?.tracked) {
        const rows = element("dl", undefined, { className: "khata-totals khata-can-totals" });
        for (const [name, value] of [["Opening cans", inventory.opening_cans], ["Delivered this month", inventory.delivered_cans],
          ["Empty cans returned", inventory.returned_cans], ["Cans with customer", inventory.cans_with_customer]]) {
          rows.append(element("dt", name), element("dd", String(value)));
        }
        card.append(rows);
      } else card.append(element("p", "Can inventory tracking has not started."));
      if (scope && canManage && statement.month === statement.current_month) {
        for (const account of accounts) {
          if(account.currency==="INR" && statement.payments_enabled){const pay=element("button","Record or confirm payment",{type:"button"});pay.onclick=()=>run(pay,async()=>{const context=await request(providerPath+"/payment-context","POST",{provider_id:account.provider_id,order_id:scope.order_id});location.assign(`/provider/payments?${new URLSearchParams({provider_id:account.provider_id,context_id:context.id})}`);},problem);card.append(pay);}
          else if (account.balance_minor > 0) paymentForm(card, scope, account, statement.month);
        }
      }
      if (inventory && scope && canManage && statement.month === statement.current_month && (!inventory.tracked || inventory.cans_with_customer > 0)) {
        canReturnForm(card, inventory, statement.month);
      }
      content.append(card);
    }
  }

  function canReturnForm(card, inventory, month) {
    const form = element("form");
    const opening = inventory.tracked ? null : field(form, "Cans already with customer (opening count)", "input", {
      type: "number", min: "0", max: "50000", step: "1", value: "0", required: true
    });
    const returned = field(form, "Empty cans returned", "input", { type: "number", required: true,
      min: "1", max: inventory.tracked ? Math.min(50000, inventory.cans_with_customer) : 50000, step: "1" });
    const save = element("button", "Record return", { type: "submit" });
    const refresh = element("button", "Refresh can balance", { type: "button", className: "secondary", hidden: true });
    const error = element("p", undefined, { role: "alert" });
    let previous, key;
    let saved = false;
    function pending(value) { savePending = close.disabled = period.disabled = year.disabled = value; }
    refresh.onclick = async () => {
      pending(true);
      try { await run(refresh, async () => render(await load(month)), error); }
      finally { pending(false); (refresh.isConnected ? refresh : period).focus(); }
    };
    form.onsubmit = event => {
      event.preventDefault();
      if (savePending || saved) return;
      return run(save, async () => {
        const count = returned.valueAsNumber;
        const held = inventory.tracked ? inventory.cans_with_customer : opening.valueAsNumber;
        if (!Number.isSafeInteger(count) || count < 1 || count > held) throw new Error("Enter a return count within the number of cans with the customer.");
        const body = { ...scope, empty_cans_returned: count, ...(opening ? { opening_cans: held } : {}) };
        const payload = JSON.stringify(body);
        if (payload !== previous) key = crypto.randomUUID();
        previous = payload;
        pending(true);
        try {
          await request(providerPath, "PATCH", body, { "Idempotency-Key": key });
          saved = true;
          save.hidden = returned.disabled = true;
          if (opening) opening.disabled = true;
          refresh.hidden = false;
          status.textContent = "Empty cans returned.";
          render(await load(month));
        } catch (reason) {
          if (!saved && reason.status === 409) {
            save.hidden = true;
            refresh.hidden = false;
            throw new Error("The can balance changed. Refresh before recording the return.");
          }
          throw reason;
        } finally {
          pending(false);
          if (!refresh.hidden) (refresh.isConnected ? refresh : period).focus();
        }
      }, error);
    };
    form.append(save, refresh, error);
    card.append(form);
  }

  function paymentForm(card, paymentScope, account, month) {
    // Steppers use whole currency units. Validate typed payments at currency precision.
    const form = element("form", undefined, { noValidate: true });
    const scale = currencyScale(account.currency);
    const amount = field(form, `Payment amount (${account.currency})`, "input", {
      type: "number", required: true, min: "0", max: account.balance_minor / scale, step: 1 / scale
    });
    const reference = field(form, "Payment reference (optional)", "input", { maxLength: 120 });
    const save = element("button", "Record payment", { type: "submit" });
    const refresh = element("button", "Refresh balance", { type: "button", className: "secondary", hidden: true });
    const error = element("p", undefined, { role: "alert" });
    let recorded = false;
    let previous;
    let key;
    function setPaymentPending(pending) {
      savePending = close.disabled = period.disabled = year.disabled = pending;
    }
    async function refreshBalance() {
      render(await load(month));
    }
    refresh.onclick = async () => {
      setPaymentPending(true);
      try {
        await run(refresh, refreshBalance, error);
      } finally {
        setPaymentPending(false);
        (refresh.isConnected ? refresh : period).focus();
      }
    };
    form.onsubmit = event => {
      event.preventDefault();
      if (!refresh.hidden || savePending) return;
      return run(save, async () => {
        const value = amount.valueAsNumber;
        const minor = Math.round(value * scale);
        if (!Number.isSafeInteger(minor) || minor <= 0 || minor / scale !== value) {
          amount.focus();
          throw new Error("Enter a valid payment amount.");
        }
        if (minor > account.balance_minor) {
          amount.focus();
          throw new Error("The payment cannot exceed the balance due.");
        }
        const detail = reference.value.trim();
        const payload = JSON.stringify([minor, detail]);
        if (payload !== previous) key = crypto.randomUUID();
        previous = payload;
        setPaymentPending(true);
        try {
          await request(providerPath, "POST", { ...paymentScope, amount_minor: minor, reference: detail }, { "Idempotency-Key": key });
          recorded = true;
          amount.disabled = true;
          reference.disabled = true;
          save.hidden = true;
          refresh.hidden = false;
          status.textContent = "Payment recorded.";
          await refreshBalance();
        } catch (error) {
          if (!recorded && error.status === 409) {
            save.hidden = true;
            refresh.hidden = false;
            throw new Error("The payment conflicts with the current balance. Refresh the balance before retrying.");
          }
          throw error;
        } finally {
          setPaymentPending(false);
          if (!refresh.hidden) (refresh.isConnected ? refresh : period).focus();
        }
      }, error);
    };
    form.append(save, refresh, error);
    card.append(form);
  }

  setMonths(initial.month);
  render(initial);
}
