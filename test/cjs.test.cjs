// The package also has to load with require().
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { Shipink, ShipinkError, ErrorCode, hasPrice } = require('../dist/cjs/index.js')

test('loads as CommonJS and works', async () => {
  const fetch = async (url) =>
    new Response(
      url.endsWith('/token')
        ? '{"access_token":"a","refresh_token":"r","expires_in":3600}'
        : '{"success":false,"meta":{"code":"NOT_FOUND","message":"not found"}}',
      { status: url.endsWith('/token') ? 200 : 404 },
    )
  const shipink = new Shipink({ username: 'u', password: 'p', environment: 'test', fetch })

  await assert.rejects(shipink.orders.get('x'), (e) => e instanceof ShipinkError && e.code === ErrorCode.NotFound)
  assert.equal(typeof hasPrice, 'function')
})
