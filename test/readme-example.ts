// Type-checked only (npm run typecheck): keeps the README quick start honest.
import { ErrorCode, Shipink, ShipinkError, hasPrice, requiresCard, type Package } from '../src/index.js'

export async function quickStart(): Promise<void> {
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
}

export async function errors(shipink: Shipink): Promise<void> {
  try {
    await shipink.shipments.delete('17ebb574')
  } catch (error) {
    if (error instanceof ShipinkError && error.code === ErrorCode.InvalidInput) {
      for (const detail of error.details) console.log(detail.field, detail.error)
      console.log(error.carrierError) // the carrier's own message, when there is one
    } else {
      throw error
    }
  }

  for await (const order of shipink.orders.all()) {
    console.log(order.id)
  }
}
