# Shipink Node.js SDK

Node.js client for the [Shipink API](https://docs.shipink.io/api): orders, rates, shipments and labels, tracking, warehouses and carriers.

- No runtime dependencies; uses the built-in `fetch`. Needs Node.js 18 or newer.
- Written in TypeScript; works from ESM (`import`) and CommonJS (`require`).
- Signs in for you, keeps the token and renews it before it expires.
- Typed requests, responses and errors.

## Install

```
npm install @shipink/node-sdk
```

## Quick start

Build against the **test** environment first ([sign up](https://app.dev.shipink.io/signup)). Real cards do not work there; use the test cards from the docs.

```ts
import { Shipink, hasPrice, requiresCard, type Package } from '@shipink/node-sdk'

const shipink = new Shipink({
  username: process.env.SHIPINK_USERNAME!,
  password: process.env.SHIPINK_PASSWORD!,
  environment: 'test',
})

// 1. The warehouse you ship from
const warehouse = (await shipink.warehouses.list()).items[0]
if (!warehouse) throw new Error('Create a warehouse first')

// 2. The order
const order = await shipink.orders.create({
  customer: {
    name: 'Ali Yılmaz',
    phone: { main: '905321234567' },
    email: { main: 'ali@example.com' },
    address: { street: 'Örnek Sokak No:1', city: 'Maltepe', state: 'İstanbul', zip: '34857', country_code: 'TR' },
  },
  items: [{ name: 'T-Shirt', quantity: 2, price: 299.9 }],
  currency: 'TRY',
  price: 599.8,
})

// 3. Prices
const pkg: Package = { weight: 1, weight_unit: 'kg', length: 20, width: 15, height: 10, dimension_unit: 'cm' }
const rates = await shipink.rates.calculate({
  warehouse_id: warehouse.id,
  recipient: [{ city: 'Maltepe', state: 'İstanbul', zip: '34857', country_code: 'TR' }],
  packages: [pkg],
})
const rate = rates.filter(hasPrice).sort((a, b) => a.carrier_service.price - b.carrier_service.price)[0]
if (!rate?.carrier_account_id) throw new Error('No carrier has a price for this route')

// 4. The shipment and its label
let cardId: string | undefined
if (requiresCard(rate)) {
  // Shipink agreement: paid from your balance / card
  const cards = await shipink.cards.list()
  cardId = cards.items.find((card) => card.default)?.id
}
const shipment = await shipink.shipments.create(
  {
    order_id: order.id,
    carrier_service_id: rate.carrier_service.id,
    carrier_account_id: rate.carrier_account_id,
    warehouse_id: warehouse.id,
    card_id: cardId,
    packages: [pkg],
  },
  { labelLanguage: 'tr' },
)
console.log('label:', shipment.document?.labels?.[0]?.pdf)

// 5. Tracking
if (shipment.tracking?.id) {
  const tracking = await shipink.trackings.get(shipment.tracking.id)
  console.log(tracking.status?.code) // pending, in-transit, delivered ...
}
```

Create **one** `Shipink` instance and share it: that reuses the token and the connections.

CommonJS works the same way: `const { Shipink } = require('@shipink/node-sdk')`.

Field names are the API's own (`order_id`, `country_code`), so the [API docs](https://docs.shipink.io/api) apply as written. Dates are ISO 8601 strings.

## What is covered

| Property | Methods |
|---|---|
| `orders` | `list`, `all`, `get`, `create`, `update`, `delete` |
| `shipments` | `list`, `all`, `get`, `create`, `delete` (cancel) |
| `rates` | `calculate` |
| `trackings` | `get` |
| `addresses` | `list`, `all`, `get`, `create`, `update`, `delete` |
| `warehouses` | `list`, `all`, `get`, `create`, `update`, `delete` |
| `carriers`, `carrierServices` | `list` |
| `carrierAccounts`, `cards` | `list`, `all` |

Every method takes an optional last argument `{ signal }` with an `AbortSignal` to cancel the call.

## Lists

`list({ page, limit })` returns one page (`items`, `total`, `hasMore`); `limit` is at most 100. `all()` fetches the pages as you iterate:

```ts
for await (const order of shipink.orders.all()) {
  // ...
}
```

## Errors

An error answer from the API is a `ShipinkError`:

```ts
import { ErrorCode, ShipinkError } from '@shipink/node-sdk'

try {
  await shipink.shipments.create(request)
} catch (error) {
  if (error instanceof ShipinkError && error.code === ErrorCode.InvalidInput) {
    for (const detail of error.details) console.log(detail.field, detail.error)
    console.log(error.carrierError) // the carrier's own message, when there is one
  } else {
    throw error
  }
}
```

- Branch on `code` (`ErrorCode`), not on `message`: the message is localized.
- `status` is the HTTP status, `details` the field errors, `body` the start of the raw answer.
- A wrong username or password is a `ShipinkAuthError` (a `ShipinkError`).
- When the SDK's own time limit runs out you get a `ShipinkTimeoutError`.

## Creating shipments safely

`shipments.create` waits for the carrier (up to 45 seconds) and is **not idempotent**.

- The SDK repeats it only when the API answers `CARRIER_UNAVAILABLE` or `SHIPMENT_CARRIER_REQUEST_TIMEOUT`. In those cases no shipment was created and any charge was reverted.
- If it ends in a `ShipinkTimeoutError` or a network error, the shipment **may exist**. Look for your order in `shipments.list()` before you send it again, or you may buy a second label.
- Cash on delivery: add `payment: { type: 'CODCash', amount: 599.8, currency: 'TRY' }`. Pass `payment_type: ['CODCash']` to `rates.calculate` to list only the services that support it.
- Returns: `direction: 'incoming'`.

## Good to know

- Prices exclude VAT. On Shipink agreements `carrier_service.charge` (or `charge_try`) is what is debited from your balance.
- A rate price of `0` means "no price for this route", not free. Check `hasPrice(rate)`.
- `delivery_time` is in hours.
- A label link returns 404 until `isLabelReady(label)`.
- Keep the credentials on the server. The token can buy labels, so do not ship it in a browser bundle.

## Options

| Option | Default | |
|---|---|---|
| `environment` | `'production'` | `'test'` is `https://api.dev.shipink.io` |
| `baseUrl` | – | Overrides `environment` |
| `timeoutMs` | 30 000 | Per request |
| `shipmentTimeoutMs` | 60 000 | For `shipments.create`; keep it above 45 000 |
| `maxRetries` | 2 | Reads on network / gateway errors, and anything the API marks retryable. `0` turns it off |
| `fetch` | global `fetch` | Your own `fetch` (proxy, tracing) |

## Development

```
npm install
npm test
```

`npm test` builds both outputs, type-checks the README example, and runs the tests against a fake `fetch`. It makes no calls to Shipink.

## License

[MIT](LICENSE)
