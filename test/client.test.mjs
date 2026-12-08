import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ErrorCode,
  Shipink,
  ShipinkAuthError,
  ShipinkError,
  ShipinkTimeoutError,
  hasPrice,
  isLabelReady,
  requiresCard,
} from '../dist/esm/index.js'

const ONE_ORDER =
  '{"success":true,"meta":{"status":200,"message":"ok"},"data":{"id":"fF3jGNEosBXM","status":"created","price":1500.50,"currency":"TRY"}}'

const json = (status, body) => ({ status, body })

/**
 * Stands in for the Shipink API. Answers /token itself and hands everything else to `handler`.
 * `handler` returns {status, body} or throws to simulate a network error.
 */
function setup(handler, options = {}) {
  const env = {
    calls: [],
    delays: [],
    now: Date.UTC(2026, 0, 1),
    latencyMs: 0,
    token: undefined, // (call) => {status, body} | undefined, overrides the built-in /token answer
    get apiCalls() {
      return this.calls.filter((c) => c.path !== '/token')
    },
    get tokenCalls() {
      return this.calls.filter((c) => c.path === '/token')
    },
  }
  let tokens = 0

  const fakeFetch = async (url, init) => {
    const call = {
      method: init.method,
      path: url.replace('https://api.dev.shipink.io', ''),
      token: init.headers.Authorization?.replace('Bearer ', ''),
      body: init.body,
      language: init.headers['X-Language'],
    }
    env.calls.push(call)

    if (env.latencyMs > 0) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, env.latencyMs)
        init.signal.addEventListener('abort', () => {
          clearTimeout(timer)
          reject(new DOMException('aborted', 'AbortError'))
        })
      })
    }

    let answer
    if (call.path === '/token') {
      answer = env.token?.(call)
      if (!answer) {
        tokens++
        answer = json(200, `{"access_token":"access-${tokens}","refresh_token":"refresh-${tokens}","expires_in":3600,"token_type":"Bearer"}`)
      }
    } else {
      answer = handler(call)
    }
    return new Response(answer.body || null, { status: answer.status })
  }

  env.client = new Shipink({
    username: 'user@example.com',
    password: 'secret',
    environment: 'test',
    fetch: fakeFetch,
    now: () => env.now,
    sleep: async (ms) => void env.delays.push(ms),
    ...options,
  })
  return env
}

const always = (status, body) => () => json(status, body)

// ─── Token ──────────────────────────────────────────────────────────────────

test('logs in once and sends the token', async () => {
  const env = setup(always(200, ONE_ORDER))

  await env.client.orders.get('a')
  await env.client.orders.get('b')

  assert.equal(env.tokenCalls.length, 1)
  assert.deepEqual(JSON.parse(env.tokenCalls[0].body), { username: 'user@example.com', password: 'secret' })
  assert.deepEqual(env.apiCalls.map((c) => c.token), ['access-1', 'access-1'])
})

test('concurrent calls share one login', async () => {
  const env = setup(always(200, ONE_ORDER))
  env.latencyMs = 20

  await Promise.all(Array.from({ length: 25 }, (_, i) => env.client.orders.get(`o${i}`)))

  assert.equal(env.tokenCalls.length, 1)
  assert.equal(env.apiCalls.length, 25)
})

test('renews with the refresh token before expiry', async () => {
  const env = setup(always(200, ONE_ORDER))

  await env.client.orders.get('a')
  env.now += (3600 - 30) * 1000 // inside the one-minute safety margin
  await env.client.orders.get('b')

  assert.equal(env.tokenCalls.length, 2)
  assert.equal(env.tokenCalls[1].body, '{"refresh_token":"refresh-1"}')
  assert.equal(env.apiCalls[1].token, 'access-2')
})

test('logs in again when the refresh token has expired', async () => {
  const env = setup(always(200, ONE_ORDER))
  env.token = (c) =>
    c.body.includes('refresh_token')
      ? json(401, '{"error":"invalid_grant","error_description":"Token is not active"}')
      : undefined

  await env.client.orders.get('a')
  env.now += 2 * 3600 * 1000
  await env.client.orders.get('b')

  assert.equal(env.tokenCalls.length, 3) // login, failed refresh, login
  assert.match(env.tokenCalls[2].body, /password/)
})

test('a rejected token is renewed and the request sent once more', async () => {
  const env = setup((c) => (c.token === 'access-1' ? json(401, '') : json(200, ONE_ORDER)))

  const order = await env.client.orders.get('a')

  assert.equal(order.id, 'fF3jGNEosBXM')
  assert.deepEqual(env.apiCalls.map((c) => c.token), ['access-1', 'access-2'])
})

test('a second 401 is reported', async () => {
  const env = setup(always(401, ''))

  await assert.rejects(env.client.orders.get('a'), (e) => e instanceof ShipinkError && e.status === 401)
  assert.equal(env.apiCalls.length, 2)
})

test('wrong credentials are an auth error', async () => {
  const env = setup(always(200, ONE_ORDER))
  env.token = () => json(401, '{"error":"invalid_grant","error_description":"Invalid user credentials"}')

  await assert.rejects(env.client.orders.get('a'), (e) => {
    assert.ok(e instanceof ShipinkAuthError && e instanceof ShipinkError)
    assert.equal(e.status, 401)
    assert.equal(e.code, 'invalid_grant')
    assert.equal(e.message, 'Invalid user credentials')
    return true
  })
  assert.equal(env.apiCalls.length, 0)
})

test('missing credentials fail at construction', () => {
  assert.throws(() => new Shipink({ username: 'u' }), TypeError)
})

// ─── Answers ────────────────────────────────────────────────────────────────

test('reads a wrapped list and its total', async () => {
  const env = setup(
    always(
      200,
      `{"success":true,"meta":{"status":200,"message":"orders successfully received","total":42},
        "data":[{"id":"fF3jGNEosBXM",
                 "customer":{"name":"Ali Yılmaz","address":{"street":"Örnek Sokak No:1","city":"Maltepe","state":"İstanbul","zip":"34857","country_code":"TR"}},
                 "items":[{"name":"T-Shirt","quantity":2,"price":299.90}],
                 "currency":"TRY","price":599.80,"payment":{"method":"credit-card","status":"completed"},
                 "status":"shipped","created_at":"2026-03-01T10:00:00Z"}]}`,
    ),
  )

  const page = await env.client.orders.list({ page: 2, limit: 1 })

  assert.equal(env.apiCalls[0].path, '/orders?page=2&limit=1')
  assert.equal(page.total, 42)
  assert.equal(page.hasMore, true)
  assert.equal(page.items.length, 1)
  assert.equal(page.items[0].customer.address.state, 'İstanbul')
  assert.equal(page.items[0].items[0].price, 299.9)
  assert.equal(page.items[0].created_at, '2026-03-01T10:00:00Z')
})

test('reads an unwrapped object as the docs show it', async () => {
  const env = setup(
    always(
      200,
      `{"id":"track_abc123","direction":"outgoing",
        "carrier":{"shipment_id":"507855220681824288","tracking_url":"https://kargo.aras.com.tr/track/507855220681824288"},
        "status":{"code":"in-transit","message":"Kargo transfer merkezinde","location":"Ankara","date":"2024-03-16T08:30:00Z"},
        "history":[{"code":"pending","date":"2024-03-15T10:00:00Z"},{"code":"in-transit","location":"Ankara","date":"2024-03-16T08:30:00Z"}]}`,
    ),
  )

  const tracking = await env.client.trackings.get('507855220681824288')

  assert.equal(env.apiCalls[0].path, '/trackings/507855220681824288')
  assert.equal(tracking.status.code, 'in-transit')
  assert.equal(tracking.history.length, 2)
  assert.equal(tracking.carrier.shipment_id, '507855220681824288')
})

test('reads rates, an unwrapped array too, with their helpers', async () => {
  const rates = `[{"id":"0-hepsijet_standart","carrier_id":"hepsijet","carrier_account_id":"4a2e",
                   "carrier_service":{"id":"hepsijet_standart","price":29.90,"currency":"TRY","delivery_time":48,"provider":"shipink","charge":35.88},
                   "cheapest":true,"carrier_degraded":true},
                  {"id":"1-yurtici_standart","carrier_service":{"id":"yurtici_standart","price":0,"provider":"user"}}]`
  const request = {
    warehouse_id: '96bfcda0',
    recipient: [{ city: 'Serdivan', state: 'Sakarya', country_code: 'TR' }],
    packages: [{ weight: 10, weight_unit: 'kg', length: 10, width: 1, height: 10, dimension_unit: 'cm' }],
    payment_type: ['CODCash'],
  }

  for (const body of [`{"data":${rates}}`, rates]) {
    const env = setup(always(200, body))
    const result = await env.client.rates.calculate(request)

    assert.deepEqual(JSON.parse(env.apiCalls[0].body), request)
    assert.equal(result.length, 2)
    assert.equal(hasPrice(result[0]), true)
    assert.equal(requiresCard(result[0]), true)
    assert.equal(result[0].carrier_service.charge, 35.88)
    assert.equal(hasPrice(result[1]), false) // 0 = no price for this route
    assert.equal(requiresCard(result[1]), false)
  }
})

test('delete accepts a message-only answer', async () => {
  const env = setup(always(200, '{"success":true,"meta":{"status":200,"message":"deleted"}}'))

  assert.equal(await env.client.warehouses.delete('96bfcda0-444f'), undefined)
  assert.equal(env.apiCalls[0].method, 'DELETE')
  assert.equal(env.apiCalls[0].path, '/warehouses/96bfcda0-444f')
})

test('all() walks the pages and stops when asked', async () => {
  const pageOf = (n, count) => `{"success":true,"meta":{"total":150},"data":[${Array(count).fill(`{"id":"p${n}"}`).join(',')}]}`
  const env = setup((c) => (c.path.includes('page=1&') ? json(200, pageOf(1, 100)) : json(200, pageOf(2, 50))))

  const seen = []
  for await (const card of env.client.cards.all()) seen.push(card.id)

  assert.equal(seen.length, 150)
  assert.deepEqual(env.apiCalls.map((c) => c.path), ['/cards?page=1&limit=100', '/cards?page=2&limit=100'])

  const first = setup(always(200, pageOf(1, 100)))
  for await (const _ of first.client.cards.all()) break
  assert.equal(first.apiCalls.length, 1)
})

test('address filters are escaped', async () => {
  const env = setup(always(200, '{"success":true,"data":[]}'))

  const page = await env.client.addresses.list({ name: 'Ali Yılmaz', phone: '+90555' })

  assert.deepEqual(page.items, [])
  assert.equal(page.hasMore, false)
  assert.equal(env.apiCalls[0].path, '/addresses?page=1&limit=10&name=Ali+Y%C4%B1lmaz&phone=%2B90555')
})

test('ids are escaped and a bad page is refused before any request', async () => {
  const env = setup(always(200, ONE_ORDER))

  await env.client.orders.update('a b', { note: 'fragile', price: 0 })
  assert.equal(env.apiCalls[0].path, '/orders/a%20b')
  assert.equal(env.apiCalls[0].body, '{"note":"fragile","price":0}')

  await assert.rejects(env.client.orders.list({ limit: 500 }), RangeError)
  assert.equal(env.apiCalls.length, 1)
})

// ─── Errors ─────────────────────────────────────────────────────────────────

test('an error answer carries code and details', async () => {
  const env = setup(
    always(
      400,
      `{"success":false,"meta":{"status":400,"code":"INVALID_INPUT","message":"There is some problem with the data you submitted.",
        "details":[{"field":"name","error":"cannot be blank"},{"field":"carrier_error","error":"Alıcı telefonu hatalı"}]}}`,
    ),
  )

  await assert.rejects(env.client.orders.create({}), (e) => {
    assert.ok(e instanceof ShipinkError)
    assert.equal(e.status, 400)
    assert.equal(e.code, ErrorCode.InvalidInput)
    assert.equal(e.message, 'There is some problem with the data you submitted.')
    assert.equal(e.details.length, 2)
    assert.equal(e.carrierError, 'Alıcı telefonu hatalı')
    assert.equal(e.retryable, false)
    return true
  })
  assert.equal(env.apiCalls.length, 1)
})

test('success:false with HTTP 200 is an error', async () => {
  const env = setup(always(200, '{"success":false,"meta":{"code":"NOT_FOUND","message":"not found"}}'))

  await assert.rejects(env.client.shipments.get('x'), (e) => e.code === ErrorCode.NotFound)
})

test('a gateway page that is not JSON is still an error with the status', async () => {
  const env = setup(always(502, '<html>Bad Gateway</html>'), { maxRetries: 0 })

  await assert.rejects(env.client.carriers.list(), (e) => {
    assert.equal(e.status, 502)
    assert.equal(e.code, undefined)
    assert.match(e.body, /Bad Gateway/)
    return true
  })
  assert.equal(env.apiCalls.length, 1)
})

// ─── Shipments and retries ──────────────────────────────────────────────────

const NEW_SHIPMENT = {
  order_id: 'Nc220IyHvpV_',
  carrier_service_id: 'aras_standart',
  carrier_account_id: 'efd4158f',
  warehouse_id: 'b4213a03',
  packages: [{ weight: 1, weight_unit: 'kg', length: 20, width: 15, height: 10, dimension_unit: 'cm' }],
  payment: { type: 'CODCash', amount: 599.8, currency: 'TRY' },
  incoterm: 'DAP',
}

const ONE_SHIPMENT = `{"success":true,"meta":{"status":200},"data":{"id":"17ebb574","order_id":"Nc220IyHvpV_",
  "carrier":{"shipment_id":"507855220681824288","carrier_id":"aras"},
  "document":{"labels":[{"process":"ready","pdf":"https://access.shipink.io/document/label.pdf"}],"etgb_form":{"url":"https://x/etgb.pdf"}},
  "tracking":{"id":"SP123","status":"pending"},"customs":{"incoterm":"DAP","reason":"sale"},"rate":{"estimated_price":45.00}}}`

test('create shipment sends the body as given and the label language as a header', async () => {
  const env = setup(always(200, ONE_SHIPMENT))

  const shipment = await env.client.shipments.create(NEW_SHIPMENT, { labelLanguage: 'en' })

  assert.equal(env.apiCalls.length, 1)
  assert.equal(env.apiCalls[0].method, 'POST')
  assert.equal(env.apiCalls[0].path, '/shipments')
  assert.equal(env.apiCalls[0].language, 'en')
  assert.deepEqual(JSON.parse(env.apiCalls[0].body), NEW_SHIPMENT)

  assert.equal(shipment.id, '17ebb574')
  assert.equal(isLabelReady(shipment.document.labels[0]), true)
  assert.equal(shipment.document.etgb_form.url, 'https://x/etgb.pdf')
  assert.equal(shipment.customs.incoterm, 'DAP')
  assert.equal(shipment.tracking.id, 'SP123')
})

for (const [status, code] of [
  [503, 'CARRIER_UNAVAILABLE'],
  [504, 'SHIPMENT_CARRIER_REQUEST_TIMEOUT'],
]) {
  test(`create shipment is repeated on ${code}`, async () => {
    let n = 0
    const env = setup(() =>
      ++n < 3
        ? json(status, `{"success":false,"meta":{"status":${status},"code":"${code}","message":"carrier"}}`)
        : json(200, ONE_SHIPMENT),
    )

    const shipment = await env.client.shipments.create(NEW_SHIPMENT)

    assert.equal(shipment.id, '17ebb574')
    assert.equal(env.apiCalls.length, 3)
    assert.deepEqual(env.delays, [1000, 2000])
  })
}

test('create shipment gives up after the configured retries', async () => {
  const env = setup(always(503, '{"success":false,"meta":{"code":"CARRIER_UNAVAILABLE","message":"down"}}'))

  await assert.rejects(env.client.shipments.create(NEW_SHIPMENT), (e) => e.retryable === true)
  assert.equal(env.apiCalls.length, 3) // first try + 2 retries
})

for (const [status, body] of [
  [400, '{"success":false,"meta":{"code":"INVALID_INPUT","message":"bad"}}'],
  [502, '<html>Bad Gateway</html>'],
  [504, ''], // a gateway timeout without the API's code: the shipment may exist
]) {
  test(`create shipment is not repeated on a plain ${status}`, async () => {
    const env = setup(always(status, body))

    await assert.rejects(env.client.shipments.create(NEW_SHIPMENT), ShipinkError)
    assert.equal(env.apiCalls.length, 1)
  })
}

test('reads are repeated on gateway errors', async () => {
  let n = 0
  const env = setup(() => (++n === 1 ? json(502, '<html/>') : json(200, ONE_ORDER)))

  await env.client.orders.get('a')
  assert.equal(env.apiCalls.length, 2)
})

test('reads are repeated on network errors but writes are not', async () => {
  let n = 0
  const env = setup(() => {
    if (++n === 1) throw new TypeError('fetch failed')
    return json(200, ONE_ORDER)
  })

  await env.client.orders.get('a')
  assert.equal(env.apiCalls.length, 2)

  n = 0
  await assert.rejects(env.client.orders.create({}), /fetch failed/)
  assert.equal(env.apiCalls.length, 3)
})

test('the time limit ends in a timeout error and is not repeated', async () => {
  const env = setup(always(200, ONE_SHIPMENT), { shipmentTimeoutMs: 100 })
  await env.client.orders.get('warm-up') // token first, so only the shipment call is slow
  env.latencyMs = 5000

  await assert.rejects(env.client.shipments.create(NEW_SHIPMENT), (e) => {
    assert.ok(e instanceof ShipinkTimeoutError)
    assert.match(e.message, /may still have been processed/)
    return true
  })
  assert.equal(env.apiCalls.length, 2)
})

test("the caller's AbortSignal cancels the call and is not repeated", async () => {
  const env = setup(always(200, ONE_ORDER))
  await env.client.orders.get('warm-up')
  env.latencyMs = 5000

  await assert.rejects(env.client.orders.get('a', { signal: AbortSignal.timeout(80) }), (e) => {
    assert.ok(!(e instanceof ShipinkTimeoutError))
    assert.equal(e.name, 'TimeoutError') // the signal's own reason
    return true
  })
  assert.equal(env.apiCalls.length, 2)
})

// ─── Found in review ────────────────────────────────────────────────────────

test('a login service that is down is not an auth error', async () => {
  const env = setup(always(200, ONE_ORDER))
  env.token = () => json(503, '<html>Service Unavailable</html>')

  await assert.rejects(
    env.client.orders.get('a'),
    (e) => e instanceof ShipinkError && !(e instanceof ShipinkAuthError) && e.status === 503,
  )
})

test('a failing refresh is not mistaken for an expired one', async () => {
  const env = setup(always(200, ONE_ORDER))
  await env.client.orders.get('a')

  env.token = () => json(502, '')
  env.now += 2 * 3600 * 1000
  await assert.rejects(env.client.orders.get('b'), (e) => e instanceof ShipinkError && e.status === 502)
  assert.equal(env.tokenCalls.length, 2) // login, failed refresh; no second login

  // The refresh token is still good once the service is back.
  env.token = undefined
  await env.client.orders.get('c')
  assert.equal(env.tokenCalls[2].body, '{"refresh_token":"refresh-1"}')
})

test('a rejected refresh token is not offered again', async () => {
  const env = setup(always(200, ONE_ORDER))
  await env.client.orders.get('a')

  env.token = () => json(401, '{"error":"invalid_grant"}')
  env.now += 2 * 3600 * 1000
  await assert.rejects(env.client.orders.get('b'), ShipinkAuthError)
  await assert.rejects(env.client.orders.get('c'), ShipinkAuthError)

  assert.equal(env.tokenCalls.length, 4) // login; refresh + login; login only
  assert.match(env.tokenCalls[3].body, /password/)
})

test('a call that is already cancelled sends nothing', async () => {
  const env = setup(always(200, ONE_ORDER))
  const controller = new AbortController()
  controller.abort()

  await assert.rejects(env.client.orders.get('a', { signal: controller.signal }), { name: 'AbortError' })
  assert.equal(env.calls.length, 0)
})

test('carrier services take the carrier id in either spelling', async () => {
  const env = setup(always(200, '{"success":true,"data":[]}'))

  await env.client.carrierServices.list({ carrierId: 'sendeo' })
  await env.client.carrierServices.list({ carrier_id: 'aras' })
  await env.client.carrierServices.list()

  assert.deepEqual(env.apiCalls.map((c) => c.path), [
    '/carrier-services?carrier_id=sendeo',
    '/carrier-services?carrier_id=aras',
    '/carrier-services',
  ])
})

test('a 2xx answer that is not JSON is an error', async () => {
  const env = setup(always(200, '<html>Welcome to the proxy</html>'))

  await assert.rejects(
    env.client.carriers.list(),
    (e) => e instanceof ShipinkError && e.status === 200 && /not JSON/.test(e.message),
  )
})