import { RequestError } from "./workspace.js";
import { maxWaterDeliveryQuantity } from "./khata.js";

const primarySupplier = { id: "fixture-water-supply", name: "Southside Water Supply" };
const secondSupplier = { id: "fixture-blue-spring", name: "Blue Spring Water Depot" };
const residentZone = "fixture-zonity";
const memberships = [
  { zone_id: "fixture-market-court", name: "Market Court, Haralur", membership_type: "non_resident" },
  { zone_id: residentZone, name: "Lakeview Residency, HSR Layout", membership_type: "resident" }
];
const offering = "water-can";
const key = "zonapp-water-can-fixture-v1";
const openStatuses = ["submitted", "acknowledged", "accepted"];
const originalRefillID = "fixture-refill";
const itemDefaults = { provider_id: primarySupplier.id, offering_slug: offering, currency: "INR", published: true, version: 1 };
const refillItems = [
  { id: "fixture-refill-5l", variant: "5 L", price_minor: 2500 },
  { id: "fixture-refill-10l", variant: "10 L", price_minor: 3500 },
  { id: "fixture-refill-15l", variant: "15 L", price_minor: 4500 },
  { id: originalRefillID, variant: "20 L", price_minor: 5000 }
].map(variant => ({
  ...itemDefaults,
  ...variant,
  product_id: "fixture-product",
  name: "Water refill",
  description: "Purified drinking water in a returnable can."
}));
const additionalItems = [
  {
    ...itemDefaults,
    id: "fixture-new-can-20l",
    product_id: "fixture-new-can",
    name: "New water can",
    description: "A sealed refill in a new reusable can.",
    variant: "20 L",
    price_minor: 25000
  },
  {
    ...itemDefaults,
    id: "fixture-tap-can-10l",
    product_id: "fixture-tap-can",
    name: "Water can with tap",
    description: "A reusable can with a built-in tap, filled with drinking water.",
    variant: "10 L",
    price_minor: 22000
  }
];
const secondSupplierItems = [
  {
    id: "fixture-blue-spring-refill-12l",
    product_id: "fixture-blue-spring-refill",
    name: "Purified water refill",
    description: "A sealed refill for a returnable water can.",
    variant: "12 L",
    price_minor: 4200
  },
  {
    id: "fixture-blue-spring-dispenser-20l",
    product_id: "fixture-blue-spring-dispenser",
    name: "Dispenser water can",
    description: "A filled returnable can with a dispenser cap.",
    variant: "20 L",
    price_minor: 8500
  }
].map(item => ({ ...itemDefaults, ...item, provider_id: secondSupplier.id }));
const initial = {
  seedVersion: 4,
  items: [...refillItems, ...additionalItems, ...secondSupplierItems],
  carts: {}, orders: []
};

export function resetFixture() {
  localStorage.removeItem(key);
}

function fixtureMonth() {
  return new Date(Date.now() + 19_800_000).toISOString().slice(0, 7);
}

function fixtureCanInventory(state, provider, month = fixtureMonth()) {
  const movements = state.canMovements.filter(entry => entry.provider_id === provider.provider_id && entry.month <= month);
  const result = { provider_id: provider.provider_id, provider_name: provider.provider_name, tracked: !!movements.length,
    opening_cans: 0, delivered_cans: 0, returned_cans: 0, cans_with_customer: 0 };
  for (const movement of movements) {
    result.opening_cans += movement.opening;
    result.cans_with_customer += movement.opening + movement.delivered - movement.returned;
    if (movement.month < month) result.opening_cans += movement.delivered - movement.returned;
    else {
      result.delivered_cans += movement.delivered;
      result.returned_cans += movement.returned;
    }
  }
  return result;
}

function fixtureCanMovement(state, order, key, delivered, returned = 0, opening) {
  if (!Number.isInteger(returned) || returned < 0 || returned > 50000 ||
    (opening !== undefined && (!Number.isInteger(opening) || opening < 0 || opening > 50000))) throw new RequestError(400);
  const old = state.canMovements.find(entry => entry.key === key && entry.provider_id === order.provider_id);
  if (old) {
    if (old.order_id !== order.id || old.delivered !== delivered || old.returned !== returned || old.opening !== (opening ?? 0)) throw new RequestError(409);
    return;
  }
  const current = fixtureCanInventory(state, order);
  if ((current.tracked && opening !== undefined) || returned > current.cans_with_customer + (opening ?? 0) + delivered) throw new RequestError(409);
  state.canMovements.push({ key, order_id: order.id, provider_id: order.provider_id, provider_name: order.provider_name,
    delivered, returned, opening: opening ?? 0, month: fixtureMonth() });
}

function fixtureKhata(state, month, order) {
  const current = fixtureMonth();
  const selected = month || current;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(selected) || selected.startsWith("0000") || selected > current) throw new RequestError(400);
  const accounts = new Map();
  const accountFor = ({ provider_id, provider_name, currency }) => {
    const accountKey = JSON.stringify([provider_id, currency]);
    if (!accounts.has(accountKey)) accounts.set(accountKey, {
      provider_id, provider_name, currency, cans: 0, opening_minor: 0, charges_minor: 0, payments_minor: 0, balance_minor: 0
    });
    return accounts.get(accountKey);
  };
  const entries = [
    ...state.orders.filter(row => row.delivered_month).map(row => ({ ...row, month: row.delivered_month })),
    ...state.payments
  ];
  if (order) accountFor(order);
  for (const entry of entries) {
    if (entry.month > selected || (order && (entry.provider_id !== order.provider_id || entry.currency !== order.currency))) continue;
    const account = accountFor(entry);
    const charge = entry.delivered_total_minor ?? 0;
    const payment = entry.amount_minor ?? 0;
    account.balance_minor += charge - payment;
    if (entry.month < selected) {
      account.opening_minor += charge - payment;
    } else {
      account.cans += entry.lines?.reduce((sum, line) => sum + line.delivered_quantity, 0) ?? 0;
      account.charges_minor += charge;
      account.payments_minor += payment;
    }
  }
  const providers = order ? [order] : [...new Map(state.canMovements.filter(row => row.month <= selected).map(row => [row.provider_id, row])).values()];
  return { month: selected, current_month: current, can_inventory: providers.map(provider => fixtureCanInventory(state, provider, selected)), accounts: [...accounts.values()].filter(account =>
    order || account.cans || account.payments_minor || account.balance_minor) };
}

export function fixtureAPI(audience, fixtureCase) {
  const activeMemberships = fixtureCase === "no-zonity" ? [] : memberships;
  const offeringEnabled = fixtureCase !== "offering-disabled";
  const deliveryAvailable = offeringEnabled && fixtureCase !== "no-coverage";
  const suppliers = fixtureCase === "two-suppliers" ? [primarySupplier, secondSupplier] : [primarySupplier];
  return async (path, method, data, headers) => {
    const route = new URL(path, location.origin);
    const state = JSON.parse(localStorage.getItem(key)) ?? structuredClone(initial);
    const save = () => localStorage.setItem(key, JSON.stringify(state));
    state.zonityPrices ??= {};
    state.customerAdjustments ??= {};
    state.payments ??= [];
    state.canMovements ??= [];
    const seedVersion = state.seedVersion ?? 1;
    const upgradeMenu = seedVersion < initial.seedVersion;
    const upgradeCarts = state.carts === undefined;
    if (upgradeMenu) {
      // Expand the original sample menu only if the provider has never edited it.
      if (state.seedVersion === undefined) {
        state.items = state.items.flatMap(item => item.id === originalRefillID && item.version === 1
          ? structuredClone(refillItems)
          : [item]);
      }
      if (seedVersion < 3) state.items.push(...structuredClone(additionalItems));
      state.items.push(...structuredClone(secondSupplierItems));
      state.seedVersion = initial.seedVersion;
    }
    if (upgradeCarts) {
      state.carts = { [residentZone]: { quantities: state.quantities, version: state.version } };
      delete state.quantities;
      delete state.version;
    }
    if (upgradeMenu || upgradeCarts) save();
    if (audience === "customer") {
      if (route.pathname === "/api/app/v1/onboarding/memberships") return { memberships: activeMemberships };
      if (route.pathname === "/api/offering/v1/water-khata") return fixtureKhata(state, route.searchParams.get("month"));
      const zoneID = data?.geo_zone_id ?? route.searchParams.get("geo_zone_id");
      if (!activeMemberships.some(member => member.zone_id === zoneID)) throw new RequestError(404);
      const servingSuppliers = deliveryAvailable
        ? suppliers.filter(supplier => supplier.id === primarySupplier.id || zoneID === residentZone)
        : [];
      const availableItems = state.items.filter(item => servingSuppliers.some(supplier => supplier.id === item.provider_id)).map(item => {
        const base = state.zonityPrices[JSON.stringify([item.id, zoneID, item.currency])] ?? item.price_minor;
        const adjustment = state.customerAdjustments[JSON.stringify([item.provider_id, item.currency])] ?? 0;
        const price = Math.max(0, base + adjustment);
        return { ...item, price_minor: price, ...(price !== base && { base_price_minor: base, customer_adjustment_minor: price - base }) };
      });
      const cart = state.carts[zoneID] ?? { quantities: {}, version: 0 };
      const cartGroups = () => servingSuppliers.flatMap(supplier => {
        const lines = availableItems.filter(item => item.provider_id === supplier.id && cart.quantities[item.id] > 0)
          .map(item => ({ ...item, quantity: cart.quantities[item.id] }));
        return lines.length ? [{ provider_id: supplier.id, provider_name: supplier.name, lines }] : [];
      });
      switch (route.pathname) {
      case "/api/offering/v1/menus": {
        const selected = route.searchParams.get("provider_id");
        const now = Date.now();
        const day = new Date(now).toISOString().slice(0, 10);
        const tomorrow = new Date(now + 86_400_000).toISOString().slice(0, 10);
        const nextDay = new Date(now + 2 * 86_400_000).toISOString().slice(0, 10);
        const followingDay = new Date(now + 3 * 86_400_000).toISOString().slice(0, 10);
        const water_delivery = {
          state: "available",
          windows: [
            { start: day + "T11:30:00Z", end: day + "T13:30:00Z" },
            { start: tomorrow + "T14:30:00Z", end: tomorrow + "T15:30:00Z" },
            { start: nextDay + "T23:30:00Z", end: followingDay + "T00:30:00Z" }
          ]
        };
        return {
          menus: servingSuppliers.filter(supplier => !selected || supplier.id === selected)
            .map(supplier => ({ provider_id: supplier.id, provider_name: supplier.name, offering_slug: offering, name: "Water Can",
              ...(fixtureCase === "scheduled" && zoneID === residentZone && { water_delivery })
            })),
          items: availableItems.filter(item => item.published && (!selected || item.provider_id === selected))
        };
      }
      case "/api/offering/v1/cart":
        if (method === "GET") {
          const groups = cartGroups();
          return { version: cart.version, groups, lines: groups.flatMap(group => group.lines) };
        }
        if (!availableItems.some(item => item.id === data.item_id)) throw new RequestError(404);
        if (data.version !== cart.version) throw new RequestError(409);
        cart.quantities[data.item_id] = data.quantity;
        cart.version++;
        state.carts[zoneID] = cart;
        save();
        return null;
      case "/api/offering/v1/purchases": {
        const groups = cartGroups();
        if (!groups.length || method !== "POST") throw new RequestError(400);
        const purchaseID = crypto.randomUUID();
        for (const group of groups) {
          const currencies = new Map();
          for (const item of group.lines) {
            if (!currencies.has(item.currency)) currencies.set(item.currency, []);
            currencies.get(item.currency).push(item);
          }
          for (const [currency, items] of currencies) {
            state.orders.unshift({ id: crypto.randomUUID(), purchase_id: purchaseID, provider_id: group.provider_id, geo_zone_id: zoneID,
              provider_name: group.provider_name, currency, status: "submitted", created_at: new Date().toISOString(),
              total_minor: items.reduce((total, item) => total + item.price_minor * item.quantity, 0),
              lines: items.map((item, index) => ({ quantity: item.quantity, line_number: index + 1, unit_price_minor: item.price_minor,
                base_price_minor: item.base_price_minor ?? item.price_minor,
                offering_name: `${item.name} · ${item.variant}` })) });
          }
          for (const item of group.lines) delete cart.quantities[item.id];
        }
        cart.version++;
        save();
        return { id: purchaseID };
      }
      }
    }

    if (audience === "provider") {
      const requested = route.searchParams.get("provider_id");
      if (route.pathname === "/api/provider/v1/provider/me") {
        if (requested && !suppliers.some(supplier => supplier.id === requested)) throw new RequestError(403);
        const selected = requested || (suppliers.length === 1 ? suppliers[0].id : undefined);
        return {
          selected_provider_id: selected, role: selected ? "provider-admin" : undefined,
          providers: suppliers.map(supplier => ({ ...supplier, provider_type: "external", active: true }))
        };
      }
      const providerID = data?.provider_id ?? requested ?? primarySupplier.id;
      if (!suppliers.some(supplier => supplier.id === providerID)) throw new RequestError(404);
      const providerItems = state.items.filter(item => item.provider_id === providerID);
      if (!offeringEnabled && route.pathname.startsWith("/api/provider/v1/offering/menu-")) throw new RequestError(404);
      switch (route.pathname) {
      case "/api/provider/v1/offering/pricing-customers": {
        const reference = (route.searchParams.get("order_ref") ?? "").trim().toLowerCase().replace(/^order /, "");
        if (reference && !/^[a-f0-9]{8,32}$/.test(reference)) throw new RequestError(400, "Enter the order number shown in Work.");
        const customers = new Map();
        for (const order of state.orders) {
          const receipt = order.purchase_id || order.id;
          if (order.provider_id !== providerID || !receipt.replaceAll("-", "").startsWith(reference) || customers.has(order.currency)) continue;
          customers.set(order.currency, { order_id: order.id, order_reference: receipt, currency: order.currency,
            fulfillment_details: order.fulfillment_details ?? "", ordered_at: order.created_at });
        }
        return { customers: [...customers.values()] };
      }
      case "/api/provider/v1/offering/water-khata": {
        const orderID = data?.order_id ?? route.searchParams.get("order_id");
        const order = state.orders.find(row => row.id === orderID && row.provider_id === providerID);
        if (!order) throw new RequestError(404);
        const statement = fixtureKhata(state, route.searchParams.get("month"), order);
        if (method === "GET") return statement;
        const key = headers?.["Idempotency-Key"];
        if (method === "PATCH") {
          if (!key || !Number.isInteger(data.empty_cans_returned) || data.empty_cans_returned < 1) throw new RequestError(400);
          fixtureCanMovement(state, order, "return:" + key, 0, data.empty_cans_returned, data.opening_cans);
          save();
          return null;
        }
        const { amount_minor, reference = "" } = data;
        if (method !== "POST" || !key || !Number.isSafeInteger(amount_minor) || amount_minor < 1 || reference.length > 120) throw new RequestError(400);
        const { provider_id, provider_name, currency } = order;
        const old = state.payments.find(payment => payment.key === key && payment.provider_id === provider_id && payment.currency === currency);
        if (old) {
          if (old.amount_minor !== amount_minor || old.reference !== reference) throw new RequestError(409);
          return null;
        }
        if (amount_minor > statement.accounts[0].balance_minor) throw new RequestError(409, "The payment is greater than the balance due.");
        state.payments.push({ key, provider_id, provider_name, currency, amount_minor, reference, month: statement.current_month });
        save();
        return null;
      }
      case "/api/provider/v1/offering/menu-zonities": {
        const offset = Number(route.searchParams.get("offset") ?? 0);
        const itemID = route.searchParams.get("item_id");
        const item = providerItems.find(row => row.id === itemID);
        if (itemID && !item) throw new RequestError(404);
        const zonities = memberships.filter(member =>
          (providerID === primarySupplier.id || member.zone_id === residentZone) &&
          (!item || (deliveryAvailable && (item.zonities?.includes(member.zone_id) ?? true)))
        ).map(member => ({
          id: member.zone_id, name: member.name, distance_km: member.zone_id === residentZone ? 0.9 : 2.8
        })).sort((first, second) => first.distance_km - second.distance_km);
        return { zonities: zonities.slice(offset, offset + 12), total: zonities.length };
      }
      case "/api/provider/v1/offering/menu-pricing": {
        const orderID = data?.order_id ?? route.searchParams.get("order_id");
        const itemID = data?.item_id ?? route.searchParams.get("item_id");
        const zoneID = data?.geo_zone_id ?? route.searchParams.get("geo_zone_id");
        const order = state.orders.find(row => row.id === orderID && row.provider_id === providerID);
        const item = providerItems.find(row => row.id === itemID);
        if (orderID ? !order : !item || !deliveryAvailable || !memberships.some(member => member.zone_id === zoneID) ||
            (providerID !== primarySupplier.id && zoneID !== residentZone)) throw new RequestError(404);
        const currency = order?.currency ?? item.currency;
        const priceKey = JSON.stringify(order ? [providerID, currency] : [itemID, zoneID, currency]);
        const prices = order ? state.customerAdjustments : state.zonityPrices;
        if (method === "GET") return { amount_minor: prices[priceKey] ?? null, currency, default_price_minor: item?.price_minor };
        if (data.amount_minor == null || (order && data.amount_minor === 0)) delete prices[priceKey];
        else prices[priceKey] = data.amount_minor;
        if (order) {
          for (const active of state.orders.filter(row => row.provider_id === providerID && row.currency === currency && openStatuses.includes(row.status))) {
            if (active.lines.some(line => line.unit_price_minor === undefined)) continue;
            active.total_minor = 0;
            for (const line of active.lines) {
              const variant = providerItems.find(entry => entry.currency === currency && `${entry.name} · ${entry.variant}` === line.offering_name);
              const zonityPrice = variant && state.zonityPrices[JSON.stringify([variant.id, active.geo_zone_id, currency])];
              line.base_price_minor ??= zonityPrice ?? variant?.price_minor ?? line.unit_price_minor;
              line.unit_price_minor = Math.max(0, line.base_price_minor + (prices[priceKey] ?? 0));
              active.total_minor += line.unit_price_minor * line.quantity;
            }
          }
        }
        save();
        return null;
      }
      case "/api/provider/v1/offering/menu-items": {
        if (method === "GET") return { items: providerItems };
        const item = providerItems.find(item => item.id === data.id);
        if (!item || item.version !== data.version) throw new RequestError(409);
        Object.assign(item, data, { version: item.version + 1 });
        save();
        return item;
      }
      case "/api/provider/v1/offering/menu-products": {
        const productID = data.product_id ?? data.creation_id;
        const remaining = state.items.filter(item => item.provider_id !== providerID || item.product_id !== productID);
        if (method === "DELETE") {
          if (remaining.length === state.items.length) throw new RequestError(404, "Menu item not found.");
          state.items = remaining;
          save();
          return null;
        }
        const items = data.variants.map(variant => {
          const previous = providerItems.find(item => item.id === variant.id && item.product_id === productID);
          return { id: previous?.id ?? crypto.randomUUID(), product_id: productID, name: data.name, description: data.description,
            variant: variant.name, price_minor: variant.price_minor, currency: variant.currency, provider_id: providerID,
            offering_slug: offering, version: (previous?.version ?? 0) + 1, published: previous?.published ?? false };
        });
        state.items = [...remaining, ...items];
        save();
        return { items };
      }
      case "/api/provider/v1/offering/work": {
        if (!offeringEnabled && method === "GET") return { orders: [] };
        if (!offeringEnabled) throw new RequestError(404);
        const orders = state.orders.filter(order => (order.provider_id ?? primarySupplier.id) === providerID);
        const status = route.searchParams.get("status");
        if (method === "GET") return { orders: orders.filter(order => !status || order.status === status ||
          (status === "open" && openStatuses.includes(order.status))).map(order => {
          const inventory = fixtureCanInventory(state, order);
          return { ...(order.delivered_total_minor === undefined ? order : {
          ...order, total_minor: order.delivered_total_minor, lines: order.lines.map(line => ({
            ...line, quantity: line.delivered_quantity, line_total_minor: line.delivered_quantity * line.unit_price_minor
          }))
        }), can_balance: { tracked: inventory.tracked, cans_with_customer: inventory.cans_with_customer } };
        }) };
        const order = orders.find(order => order.id === data.order_id);
        if (!order) throw new RequestError(409);
        if (data.next_status === "fulfilled") {
          if (data.status !== "accepted" || !["accepted", "fulfilled"].includes(order.status)) throw new RequestError(409);
          if (order.lines.some(line => line.unit_price_minor === undefined)) throw new RequestError(409, "Place a new fixture order to capture delivery counts.");
          const counts = new Map(data.delivered_lines?.map(line => [line.line_number, line.quantity]));
          if (counts.size !== order.lines.length || counts.size !== data.delivered_lines?.length ||
            ![...counts.values()].some(count => count > 0) || order.lines.some(line => {
              const count = counts.get(line.line_number);
              return !Number.isInteger(count) || count < 0 || count > maxWaterDeliveryQuantity;
            })) throw new RequestError(400);
          if (order.status === "fulfilled") {
            if (order.lines.some(line => line.delivered_quantity !== counts.get(line.line_number))) throw new RequestError(409);
            if (data.empty_cans_returned !== undefined || data.opening_cans !== undefined) {
              if (!state.canMovements.some(entry => entry.key === "delivery:" + order.id)) throw new RequestError(409);
              fixtureCanMovement(state, order, "delivery:" + order.id, [...counts.values()].reduce((total, count) => total + count, 0), data.empty_cans_returned, data.opening_cans);
            }
            return null;
          }
          fixtureCanMovement(state, order, "delivery:" + order.id, [...counts.values()].reduce((total, count) => total + count, 0), data.empty_cans_returned, data.opening_cans);
          order.empty_cans_returned = data.empty_cans_returned ?? 0;
          for (const line of order.lines) line.delivered_quantity = counts.get(line.line_number);
          order.delivered_total_minor = order.lines.reduce((sum, line) => sum + line.delivered_quantity * line.unit_price_minor, 0);
          order.delivered_month = fixtureMonth();
        } else if (order.status !== data.status) {
          throw new RequestError(409);
        }
        order.status = data.next_status;
        save();
        return null;
      }
      }
    }
    throw new RequestError(404, "This operation is unavailable in the Water Can fixture.");
  };
}
