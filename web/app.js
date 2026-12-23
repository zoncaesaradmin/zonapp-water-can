import { customerScreen } from "./customer.js";
import { providerScreen } from "./provider.js";
import { configure, element, link, request, run } from "./workspace.js";
import { mountWorkspaceHeader } from "./workspace-header/header.js";

const provider = location.pathname.startsWith("/provider/");
const audience = provider ? "provider" : "customer";
const workspace = provider ? "/provider" : "/app";
const content = document.querySelector("#content");
const cartShortcut = provider ? undefined : element("div");
const header = mountWorkspaceHeader(document.querySelector("#workspace-header"), {
  backHref: workspace,
  title: document.querySelector("#page-title"),
  actions: cartShortcut
});
let fixtureCase;

async function start() {
  content.replaceChildren();
  cartShortcut?.replaceChildren();
  header.setBack(workspace);
  header.setPrevious();
  header.setContext();
  const auth = provider ? "/api/provider/v1/auth/session" : "/api/app/v1/auth/session";
  const session = await request(auth).catch(error => {
    if (error.status === 401) return null;
    throw error;
  });
  if (session?.fixtureCase && session.fixtureCase !== fixtureCase) {
    const { mountFixturePicker } = await import("/_zon/fixture-picker.mjs");
    const { resetFixture } = await import("./fixture.mjs");
    fixtureCase = await mountFixturePicker(document.querySelector("#fixture-controls"), { onReset: resetFixture });
  }
  if (!session?.authenticated) {
    // An older fixture gateway lacks the session header. In that case, check the local app.
    if (session?.fixture || (location.hostname === "127.0.0.1" && (await fetch("./fixture.mjs", { method: "HEAD" })).ok)) {
      const button = element("button", `Sign in as fixture ${audience}`, { type: "button" });
      button.onclick = () => run(button, async () => {
        await request(`/_zon/fixture-session/${audience}`, "POST");
        await openApp();
      });
      content.append(button);
    } else {
      const next = location.pathname + location.search + location.hash;
      content.append(link(`Sign in as ${audience}`, `${workspace}/login?${new URLSearchParams({ next })}`, "action"));
    }
    return;
  }
  const config = await request(`/api/${audience}/v1/applications/water-can/workspace`);
  if (config.fixture) {
    const { fixtureAPI } = await import("./fixture.mjs");
    configure(fixtureAPI(audience, fixtureCase));
  }
  if (provider) await providerScreen(content, config.offering_slug, header, config.fixture);
  else await customerScreen(content, config.offering_slug, config.fixture, cartShortcut, header);
}

const retry = document.querySelector("#retry");
async function openApp(button) {
  const opened = await run(button, start);
  if (opened && button) document.querySelector("#page-title").focus();
  retry.hidden = opened;
}
retry.onclick = () => openApp(retry);
void openApp();
