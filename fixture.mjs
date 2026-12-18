import { RequestError } from "./workspace.js";

const provider = "fixture-water-supply";
const zone = "fixture-zonity";
const offering = "water-can";
const key = "zonapp-water-can-fixture-v1";
const initial = {
  items: [{ id: "fixture-refill", product_id: "fixture-product", name: "Water refill", description: "Delivered to your Zonity.",
    variant: "20 L", provider_id: provider, offering_slug: offering, price_minor: 5000, currency: "INR",
    published: true, version: 1 }],
  quantities: {}, version: 0, orders: []
};

export function fixtureAPI(audience) {
  return async (path, method, data) => {
    const route = new URL(path, location.origin);
    const state = JSON.parse(localStorage.getItem(key)) ?? structuredClone(initial);
    const save = () => localStorage.setItem(key, JSON.stringify(state));
    const cartLines = () => state.items.filter(item => state.quantities[item.id] > 0)
      .map(item => ({ ...item, quantity: state.quantities[item.id] }));
    if (audience === "customer") {
      switch (route.pathname) {
      case "/api/app/v1/onboarding/memberships":
        return { memberships: [{ zone_id: zone, name: "Fixture Zonity" }] };
      case "/api/offering/v1/menus":
        return { menus: [{ provider_id: provider, provider_name: "Fixture Water Supply", offering_slug: offering, name: "Water Can" }],
          items: state.items.filter(item => item.published) };
      case "/api/offering/v1/cart":
        if (method === "GET") return { version: state.version, lines: cartLines() };
        if (data.version !== state.version) throw new RequestError(409);
        state.quantities[data.item_id] = data.quantity;
        state.version++;
        save();
        return null;
      case "/api/offering/v1/purchases": {
        const lines = cartLines();
        if (!lines.length || method !== "POST") throw new RequestError(400);
        const id = crypto.randomUUID();
        state.orders.unshift({ id, purchase_id: id, status: "submitted", currency: "INR",
          total_minor: lines.reduce((total, item) => total + item.price_minor * item.quantity, 0),
          lines: lines.map(item => ({ quantity: item.quantity, offering_name: `${item.name} · ${item.variant}` })) });
        state.quantities = {};
        state.version++;
        save();
        return { id };
      }
      }
    }

    if (audience === "provider") {
      switch (route.pathname) {
      case "/api/provider/v1/provider/me":
        return { selected_provider_id: provider, role: "provider-admin",
          providers: [{ id: provider, name: "Fixture Water Supply", provider_type: "external", active: true }] };
      case "/api/provider/v1/offering/menu-items": {
        if (method === "GET") return { items: state.items };
        const item = state.items.find(item => item.id === data.id);
        if (!item || item.version !== data.version) throw new RequestError(409);
        Object.assign(item, data, { version: item.version + 1 });
        save();
        return item;
      }
      case "/api/provider/v1/offering/menu-products": {
        if (method === "DELETE") {
          const items = state.items.filter(item => item.product_id !== data.product_id);
          if (items.length === state.items.length) throw new RequestError(404, "Menu item not found.");
          state.items = items;
          save();
          return null;
        }
        const productID = data.product_id ?? data.creation_id;
        const items = data.variants.map(variant => {
          const previous = state.items.find(item => item.id === variant.id);
          return { id: variant.id ?? crypto.randomUUID(), product_id: productID, name: data.name, description: data.description,
            variant: variant.name, price_minor: variant.price_minor, currency: variant.currency, provider_id: provider,
            offering_slug: offering, version: (previous?.version ?? 0) + 1, published: previous?.published ?? false };
        });
        state.items = [...state.items.filter(item => item.product_id !== productID), ...items];
        save();
        return { items };
      }
      case "/api/provider/v1/offering/work": {
        if (method === "GET") return { orders: state.orders.filter(order => !route.searchParams.get("status") || order.status === route.searchParams.get("status")) };
        const order = state.orders.find(order => order.id === data.order_id && order.status === data.status);
        if (!order) throw new RequestError(409);
        order.status = data.next_status;
        save();
        return null;
      }
      }
    }
    throw new RequestError(404, "This operation is unavailable in the Water Can fixture.");
  };
}
