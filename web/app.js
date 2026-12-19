import { customerScreen } from "./customer.js";
import { providerScreen } from "./provider.js";
import { configure, element, link, request, run } from "./workspace.js";

const provider = location.pathname.startsWith("/provider/");
const audience = provider ? "provider" : "customer";
const workspace = provider ? "/provider" : "/app";
const content = document.querySelector("#content");
const backLink = document.querySelector("#back");
backLink.href = workspace;
if (!provider) backLink.textContent = "Back to Dashboard";
let fixtureCase;

async function start() {
  content.replaceChildren();
  const auth = provider ? "/api/provider/v1/auth/session" : "/api/app/v1/auth/session";
  const session = await request(auth);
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
        await start();
      });
      content.append(button);
    } else {
      content.append(link(`Sign in as ${audience}`, `${workspace}/login`, "action"));
    }
    return;
  }
  const config = await request(`/api/${audience}/v1/applications/water-can/workspace`);
  if (config.fixture) {
    const { fixtureAPI } = await import("./fixture.mjs");
    configure(fixtureAPI(audience, fixtureCase));
  }
  await (provider ? providerScreen : customerScreen)(content, config.offering_slug, config.fixture);
}

run(null, start);
