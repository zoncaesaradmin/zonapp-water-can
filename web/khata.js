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
    type: "number", required: true, step: "1", min: "0", max: maxWaterDeliveryQuantity
  }));
  const charge = element("output", undefined, { hidden: true });
  const problem = element("p", undefined, { role: "alert" });
  const save = element("button", "Confirm delivery", { type: "submit" });
  form.append(charge, save, problem);
  form.addEventListener("input", () => {
    const amount = counts.reduce((total, input, index) => total + input.valueAsNumber * order.lines[index].unit_price_minor, 0);
    charge.hidden = !counts.every(input => input.validity.valid) || !Number.isSafeInteger(amount);
    if (!charge.hidden) charge.textContent = `Final delivery charge ${money(amount, order.currency)}`;
    problem.textContent = "";
  });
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
      close.disabled = true;
      try {
        await saveDelivery(lines);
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
    if (!statement.accounts.length) content.append(element("p", "No Water Can khata activity for this period."));
    for (const account of statement.accounts) {
      const card = element("section", undefined, { className: "panel" });
      const display = amount => money(amount, account.currency);
      const rows = element("dl", undefined, { className: "khata-totals" });
      for (const [name, value] of [
        ["Cans delivered", String(account.cans)], ["Opening balance", display(account.opening_minor)],
        ["Monthly total", display(account.charges_minor)], ["Payments recorded", display(account.payments_minor)],
        ["Balance due", display(account.balance_minor)]
      ]) rows.append(element("dt", name), element("dd", value));
      if (!scope) card.append(element("h4", account.provider_name || "Supplier"));
      card.append(rows);
      if (canManage && statement.month === statement.current_month && account.balance_minor > 0) {
        paymentForm(card, scope, account, statement.month);
      }
      content.append(card);
    }
  }

  function paymentForm(card, paymentScope, account, month) {
    // Steppers use whole currency units. Validate typed payments at currency precision.
    const form = element("form", undefined, { noValidate: true });
    const scale = currencyScale(account.currency);
    const amount = field(form, `Payment amount (${account.currency})`, "input", {
      type: "number", required: true, min: "0", max: account.balance_minor / scale, step: "1"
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
