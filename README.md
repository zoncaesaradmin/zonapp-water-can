# Water Can

Customers open the Water Can Zonapp, browse their suppliers, and place orders
using the shared cart. On the appliance, providers manage variants and prices
in **Menus**, and handle deliveries and khata in **Work**. Work opens to active
orders. Use the status filter to see closed orders.

The app's browser calls the existing platform APIs using each audience's
same-origin session. The platform owns provider roles, geographic eligibility,
menus, cart drafts, purchases, and order status. The app workload serves the
screens and their scoped workspace endpoint.

## Delivery windows

When a supplier configures Water Can delivery windows for the selected Zonity,
the supplier menu shows the next window, its ordering cutoff and following
windows. The platform cart confirms the exact window and Activity shows it on
the order. Providers manage the schedule from **Zonities we serve** or from
**Work → Delivery schedule** on the appliance.

## Water Can pricing

The provider administrator sets the supplier default when editing a variant
in **Menus**. Expand the item and use **Zonity price** on the variant to set a
price for a Zonity the supplier serves. Open **Customer pricing** in the
Water Can menu to set or clear a surcharge or discount per can in the order
currency. Select a recent customer from the dropdown.
The adjustment applies to new and open orders across the supplier's Zonities.
Both the provider's Work page and the customer's Activity page show the updated
amount. Completed, declined, and cancelled orders keep their recorded amounts.

## Monthly khata

- In **Work**, the supplier accepts an order, selects **Mark completed**, and
  enters how many cans arrived for each item. Water Can charges those quantities
  at the unit prices in effect when delivery is confirmed. An order closed with a partial delivery
  is complete and its undelivered cans are excluded from the balance.
- At delivery confirmation, enter the empty cans actually collected (zero if
  none). Enter the opening count already with an existing customer only when
  starting tracking. The confirmation shows how many cans remain with that
  customer after the exchange.
- Each supplier's monthly khata shows the demand and the **Can balance**,
  including opening cans, deliveries, returns and the remaining count. This balance carries across months for
  each supplier and customer, regardless of payment currency. Provider admins
  can record returns separately when no delivery is taking place. Older
  deliveries have unknown returns and are excluded from the inventory totals.
- Customers open **My khata**. Suppliers open **Customer khata** from an order
  for that customer. Both show delivered cans, monthly charges, payments,
  opening balance and balance due. Each supplier and currency has its own
  account. The statement carries unpaid balances into the next month.
- A provider administrator records money already received under **Record
  payment**, with an optional reference. A payment can cover any part of the
  balance and posts in the current month. Statements use India Standard Time.
  Completed orders from before delivery counts were recorded stay outside the khata.

On an appliance, roll out the platform's offering service, application
identity and workspace UI changes together with this mini-app.

## Develop with the public kit

Install Go 1.26 and Node.js 22 or later. Download
Zonapp Kit 1.0.14 or later and its SHA-256 checksum from the
[Developers page](https://zonity.in/developers/).
Run `shasum -a 256 -c zonapp-kit-v1.tar.gz.sha256` before unpacking it.
For standalone development, export `KIT` with the extracted directory path.
In a maintainer workspace, export `ZON_WS` to use `$ZON_WS/zonapp-kit` by default.
The app's `make test`, `make run`, and `make package` commands call
`build-app.sh` from the selected kit. The script uses the kit's Go SDK directly,
so the next build picks up a refreshed kit.

With a preview-capable kit selected, run this from the app root.

```sh
make test
make preview
```

In a maintainer workspace, you can use the kit source directly.

```sh
KIT=../appliance-code/mini-apps/kit make preview
```

Open the printed customer and provider URLs in the same browser profile.

1. Click **Sign in as fixture customer**. Add a refill, choose **View cart**
   on the ordering page, and place a fixture order after reviewing the cart.
2. Click **Sign in as fixture provider**. The order is visible in the queue.
   Accept it and complete delivery. Use **Add item** to try editing
   the fixture menu.

The kit switches audience when you sign in to the other screen. Fixture data
is stored in the test browser profile. The fixture provider starts with an
active business and a published menu. On the appliance, **View cart** and the
header **Cart** shortcut both open the shared checkout for the current Zonity.

To use the same browser storage on each run, set `ZONAPP_PREVIEW_PORT` to a
fixed port. Press Ctrl+C to stop the app and gateway.

Use **Fixture case** and **Apply case** on either screen to switch among
**Ready to order**, **Scheduled deliveries**, **Two suppliers**, **No Zonity**, **No delivery coverage**, and
**Provider hasn’t enabled Water Can**. Returning to **Ready to order** restores
the normal demo view with your existing cart, menu, and orders.

In **Two suppliers**, Water Can opens in **Lakeview Residency, HSR Layout**
by default. Use the supplier picker to switch between Southside Water Supply
and Blue Spring Water Depot. To try **Market Court, Haralur**, append
`?zone_id=fixture-market-court` to the customer URL.
The fixture cart groups items by supplier. Checkout places a separate order
in each supplier’s queue.
To open those provider queues in the preview, append
`?provider_id=fixture-water-supply` or `?provider_id=fixture-blue-spring`
to the provider URL.

Use **Reset fixture** to clear the saved carts, orders and khata payments and
restore the sample menu in this browser. The selected case and fixture sign-in carry
through the page refresh.

Run the fixture browser tests from this repository:

```sh
npm --prefix verification ci
npm --prefix verification exec -- playwright install chromium
npm --prefix verification test
```

## Package and run on the appliance

Run `make package` with a running Linux Podman engine to build for AMD64.
Use `TARGET_ARCH=arm64` for an ARM64 appliance. The image, descriptor and
OpenAPI files in `release/<architecture>/` form one submission. For asset
names, publishing, and lock updates, follow the
[appliance release guide](https://github.com/zoncaesaradmin/appliance-release/blob/main/docs/developer-guide.md#ship-reviewed-mini-apps-in-a-regular-appliance-release).

On a clean application appliance with Water Can selected:

1. Enable Water Can for external providers in the operator catalog. Sign in as
   a provider admin, request participation, and turn on coverage for the test
   Zonity in **Zonities we serve**.
2. Open **Menus** in the provider workspace. Set up and publish a Water Can
   variant.
3. Sign in as an active member of that Zonity. Open Water Can from **Explore**
   or **Mini apps**, add an item, and choose **View cart**. Review and place the
   order in the platform cart.
4. Accept and complete the order in **Work**. Enter the quantities
   delivered and check the charge under **Customer khata**.
5. Record a partial payment and check the resulting balance under **My khata**
   in the customer app.

- Customer screen `/app/mini-apps/water-can/`
- Provider work queue `/provider/work?offering=water-can`
- App metadata and API contract [openapi.json](openapi.json)
