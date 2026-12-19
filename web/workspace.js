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
  const wrapper = element("label", label);
  wrapper.append(control);
  parent.append(wrapper);
  return control;
}

export function option(select, id, name) {
  select.append(element("option", name, { value: id }));
}

export function action(label, handle, className = "secondary") {
  const button = element("button", label, { type: "button", className });
  button.onclick = () => run(button, handle);
  return button;
}

export function url(path, params) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value));
  return query.size ? `${path}?${query}` : path;
}

export class RequestError extends Error {
  constructor(status, detail) {
    super(detail || (status === 401 ? "Your session has expired. Open the workspace to sign in." : `Request failed (HTTP ${status}).`));
    this.status = status;
  }
}

export async function request(path, method = "GET", data) {
  if (fixture) return fixture(path, method, data);
  const body = data === undefined ? undefined : JSON.stringify(data);
  const response = await fetch(path, {
    method, body, credentials: "same-origin",
    headers: body ? { "Content-Type": "application/json" } : undefined
  });
  const result = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new RequestError(response.status, result?.detail);
  if (response.headers.get("X-Zonapp-Fixture") === "1") {
    return { ...result, fixture: true, fixtureCase: response.headers.get("X-Zonapp-Fixture-Case") };
  }
  return result;
}

export async function run(button, operation) {
  const problem = document.querySelector("#problem");
  document.querySelector("#status").textContent = "";
  problem.textContent = "";
  if (button) button.disabled = true;
  try {
    await operation();
  } catch (error) {
    problem.textContent = error.message;
  } finally {
    if (button) button.disabled = false;
  }
}

export function announce(message) {
  document.querySelector("#status").textContent = message;
}

export function money(amount, currency) {
  const format = new Intl.NumberFormat("en-IN", { style: "currency", currency });
  return format.format(amount / 10 ** format.resolvedOptions().maximumFractionDigits);
}
