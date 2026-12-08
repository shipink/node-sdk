import {
  Addresses,
  CarrierAccounts,
  CarrierServices,
  Carriers,
  Cards,
  Orders,
  Rates,
  Shipments,
  Trackings,
  Warehouses,
} from './resources.js'
import { Transport, type ShipinkOptions } from './transport.js'

/**
 * Client for the Shipink API. It signs in on first use, keeps the token and renews it before it
 * expires. Create one and share it for the life of the application.
 *
 * ```ts
 * const shipink = new Shipink({ username, password, environment: 'test' })
 * const order = await shipink.orders.create({ ... })
 * ```
 */
export class Shipink {
  readonly orders: Orders
  readonly shipments: Shipments
  readonly rates: Rates
  readonly trackings: Trackings
  /** The address book. */
  readonly addresses: Addresses
  readonly warehouses: Warehouses
  readonly carriers: Carriers
  readonly carrierServices: CarrierServices
  readonly carrierAccounts: CarrierAccounts
  readonly cards: Cards

  constructor(options: ShipinkOptions) {
    const transport = new Transport(options)
    this.orders = new Orders(transport)
    this.shipments = new Shipments(transport)
    this.rates = new Rates(transport)
    this.trackings = new Trackings(transport)
    this.addresses = new Addresses(transport)
    this.warehouses = new Warehouses(transport)
    this.carriers = new Carriers(transport)
    this.carrierServices = new CarrierServices(transport)
    this.carrierAccounts = new CarrierAccounts(transport)
    this.cards = new Cards(transport)
  }
}

export { VERSION } from './transport.js'
export type { RequestOptions, ShipinkOptions } from './transport.js'
export { ErrorCode, ShipinkAuthError, ShipinkError, ShipinkTimeoutError } from './errors.js'
export type { ErrorDetail } from './errors.js'
export type {
  Addresses,
  CarrierAccounts,
  CarrierServices,
  Carriers,
  Cards,
  Orders,
  Rates,
  ShipmentCreateOptions,
  Shipments,
  Trackings,
  Warehouses,
} from './resources.js'
export * from './types.js'
