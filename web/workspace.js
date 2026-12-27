import { appendNumberField } from "./workspace-header/number-field.js";

let fixture;

export function configure(api) {
  fixture = api;
}

export function element(tag, text, properties = {}) {
  const node = Object.assign(document.createElement(tag), properties);
  if (text !== undefined) node.textContent = text;
  return node;
}

export function link(label, href, className = "") {
  return element("a", label, { href, className });
}

export function field(parent, label, tag, properties = {}) {
  const control = element(tag, undefined, properties);
  if (tag === "input" && control.type === "number") return appendNumberField(parent, label, control);
  const wrapper = element("label", label);
  wrapper.append(control);
  parent.append(wrapper);
  return control;
}

export function option(select, id, name) {
  select.append(element("option", name, { value: id }));
}

export function action(label, handle, className = "secondary", problem) {
  const button = element("button", label, { type: "button", className });
  button.onclick = () => run(button, handle, problem);
  return button;
}

export function workspaceDialog(title, opener) {
  const dialog = element("dialog", undefined, { ariaLabel: title });
  const controls = element("div", undefined, { className: "dialog-header" });
  controls.append(element("h3", title), action("Close", () => dialog.close()));
  dialog.append(controls);
  dialog.addEventListener("close", () => {
    dialog.remove();
    if (opener.isConnected) opener.focus();
  });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

export function url(path, params) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value));
  return query.size ? `${path}?${query}` : path;
}

const catalogErrorCopy = new Map([
  ["offering menu is unavailable", "This menu is unavailable."],
  ["offering unavailable", "Water Can is unavailable right now."],
  ["offering access forbidden", "You don’t have access to Water Can."],
  ["offering catalog entry is disabled", "Water Can is disabled in the catalog."],
  ["offering not found", "Water Can could not be found."],
  ["provider offering not found", "Water Can is unavailable for this provider."]
]);

export class RequestError extends Error {
  constructor(status, detail) {
    const copy = typeof detail === "string" ? catalogErrorCopy.get(detail.trim().toLowerCase()) ?? detail : "";
    super(copy || (status === 401 ? "Your session has expired. Open the workspace to sign in." : `Request failed (HTTP ${status}).`));
    this.status = status;
  }
}

export async function request(path, method = "GET", data, headers = {}) {
  if (fixture) return fixture(path, method, data, headers);
  const body = data === undefined ? undefined : JSON.stringify(data);
  const response = await fetch(path, {
    method, body, credentials: "same-origin",
    headers: body ? { ...headers, "Content-Type": "application/json" } : headers
  });
  const result = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new RequestError(response.status, result?.detail);
  if (response.headers.get("X-Zonapp-Fixture") === "1") {
    return { ...result, fixture: true, fixtureCase: response.headers.get("X-Zonapp-Fixture-Case") };
  }
  return result;
}

export async function run(button, operation, problem = document.querySelector("#problem")) {
  if (button?.disabled) return false;
  const status = document.querySelector("#status");
  window.clearTimeout(successTimer);
  status.textContent = "";
  problem.textContent = "";
  if (button) button.disabled = true;
  try {
    await operation();
    return true;
  } catch (error) {
    problem.textContent = error.message;
    return false;
  } finally {
    if (button) button.disabled = false;
  }
}

let successTimer;
export function announce(message, { visible = false } = {}) {
  const status = document.querySelector("#status");
  window.clearTimeout(successTimer);
  status.classList.toggle("sr-only", !visible);
  status.textContent = message;
  if (visible) successTimer = window.setTimeout(() => status.classList.add("sr-only"), 5000);
}

export function money(amount, currency) {
  const format = new Intl.NumberFormat("en-IN", { style: "currency", currency });
  return format.format(amount / 10 ** format.resolvedOptions().maximumFractionDigits);
}
