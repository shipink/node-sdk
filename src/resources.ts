import type { RequestOptions, Transport } from './transport.js'
import type {
  AddressBookEntry,
  AddressBookRequest,
  AddressListParams,
  Card,
  Carrier,
  CarrierAccount,
  CarrierService,
  ListParams,
  Order,
  OrderCreateRequest,
  OrderUpdateRequest,
  Page,
  Rate,
  RateRequest,
  Shipment,
  ShipmentCreateRequest,
  Tracking,
  Warehouse,
  WarehouseCreateRequest,
  WarehouseUpdateRequest,
} from './types.js'

function id(path: string, value: string): string {
  if (!value) throw new TypeError(`Shipink: an id is required for ${path}.`)
  return `${path}/${encodeURIComponent(value)}`
}

/** Orders. An order must exist before a shipment can be created for it. */
export class Orders {
  /** @internal */
  constructor(private readonly transport: Transport) {}

  /** One page of orders. */
  list(params?: ListParams, options?: RequestOptions): Promise<Page<Order>> {
    return this.transport.page('/orders', params, {}, options)
  }

  /** Every order, fetched page by page as you iterate. */
  all(options?: RequestOptions): AsyncGenerator<Order, void, undefined> {
    return this.transport.all('/orders', {}, options)
  }

  get(orderId: string, options?: RequestOptions): Promise<Order> {
    return this.transport.one('GET', id('/orders', orderId), options)
  }

  create(order: OrderCreateRequest, options?: RequestOptions): Promise<Order> {
    return this.transport.one('POST', '/orders', { ...options, body: order })
  }

  update(orderId: string, changes: OrderUpdateRequest, options?: RequestOptions): Promise<Order> {
    return this.transport.one('PUT', id('/orders', orderId), { ...options, body: changes })
  }

  delete(orderId: string, options?: RequestOptions): Promise<void> {
    return this.transport.remove(id('/orders', orderId), options)
  }
}

export interface ShipmentCreateOptions extends RequestOptions {
  /** Language of the label. */
  labelLanguage?: 'tr' | 'en'
}

/** Shipments and their labels. */
export class Shipments {
  /** @internal */
  constructor(private readonly transport: Transport) {}

  /** One page of shipments. */
  list(params?: ListParams, options?: RequestOptions): Promise<Page<Shipment>> {
    return this.transport.page('/shipments', params, {}, options)
  }

  /** Every shipment, fetched page by page as you iterate. */
  all(options?: RequestOptions): AsyncGenerator<Shipment, void, undefined> {
    return this.transport.all('/shipments', {}, options)
  }

  get(shipmentId: string, options?: RequestOptions): Promise<Shipment> {
    return this.transport.one('GET', id('/shipments', shipmentId), options)
  }

  /**
   * Creates a shipment and its label. It waits for the carrier and can take up to 45 seconds.
   *
   * It is not idempotent. It is repeated automatically only when the API says no shipment was
   * created (`ShipinkError.retryable`). If it ends in a `ShipinkTimeoutError` or a network error,
   * the shipment may exist: look for your order in `list()` before sending it again, or you may
   * buy a second label.
   */
  create(shipment: ShipmentCreateRequest, options: ShipmentCreateOptions = {}): Promise<Shipment> {
    return this.transport.one('POST', '/shipments', {
      signal: options.signal,
      body: shipment,
      timeoutMs: this.transport.shipmentTimeoutMs,
      language: options.labelLanguage,
    })
  }

  /**
   * Cancels a shipment. Only pending or cancelled shipments can be deleted; one that was handed
   * to the carrier or delivered answers `INVALID_INPUT`.
   */
  delete(shipmentId: string, options?: RequestOptions): Promise<void> {
    return this.transport.remove(id('/shipments', shipmentId), options)
  }
}

/** Shipping prices. */
export class Rates {
  /** @internal */
  constructor(private readonly transport: Transport) {}

  /**
   * Prices from the carriers available for these packages and this recipient. Prices exclude
   * VAT, and a price of 0 means "no price for this route" (see `hasPrice`).
   */
  calculate(request: RateRequest, options?: RequestOptions): Promise<Rate[]> {
    return this.transport.list('POST', '/rates', { ...options, body: request })
  }
}

/** Delivery status. */
export class Trackings {
  /** @internal */
  constructor(private readonly transport: Transport) {}

  /** @param trackingNumber `shipment.tracking.id` */
  get(trackingNumber: string, options?: RequestOptions): Promise<Tracking> {
    return this.transport.one('GET', id('/trackings', trackingNumber), options)
  }
}

/** The address book: saved customer and recipient addresses. */
export class Addresses {
  /** @internal */
  constructor(private readonly transport: Transport) {}

  /** One page of the address book, optionally filtered by name, phone or e-mail. */
  list(params: AddressListParams = {}, options?: RequestOptions): Promise<Page<AddressBookEntry>> {
    const { name, phone, email, ...paging } = params
    return this.transport.page('/addresses', paging, { name, phone, email }, options)
  }

  /** Every matching entry, fetched page by page as you iterate. */
  all(
    filter: Omit<AddressListParams, keyof ListParams> = {},
    options?: RequestOptions,
  ): AsyncGenerator<AddressBookEntry, void, undefined> {
    return this.transport.all('/addresses', { name: filter.name, phone: filter.phone, email: filter.email }, options)
  }

  get(addressId: string, options?: RequestOptions): Promise<AddressBookEntry> {
    return this.transport.one('GET', id('/addresses', addressId), options)
  }

  create(entry: AddressBookRequest, options?: RequestOptions): Promise<AddressBookEntry> {
    return this.transport.one('POST', '/addresses', { ...options, body: entry })
  }

  /** Only the fields you send are changed. */
  update(addressId: string, changes: AddressBookRequest, options?: RequestOptions): Promise<AddressBookEntry> {
    return this.transport.one('PUT', id('/addresses', addressId), { ...options, body: changes })
  }

  delete(addressId: string, options?: RequestOptions): Promise<void> {
    return this.transport.remove(id('/addresses', addressId), options)
  }
}

/** Warehouses: the addresses you ship from. */
export class Warehouses {
  /** @internal */
  constructor(private readonly transport: Transport) {}

  /** One page of warehouses. */
  list(params?: ListParams, options?: RequestOptions): Promise<Page<Warehouse>> {
    return this.transport.page('/warehouses', params, {}, options)
  }

  /** Every warehouse, fetched page by page as you iterate. */
  all(options?: RequestOptions): AsyncGenerator<Warehouse, void, undefined> {
    return this.transport.all('/warehouses', {}, options)
  }

  get(warehouseId: string, options?: RequestOptions): Promise<Warehouse> {
    return this.transport.one('GET', id('/warehouses', warehouseId), options)
  }

  create(warehouse: WarehouseCreateRequest, options?: RequestOptions): Promise<Warehouse> {
    return this.transport.one('POST', '/warehouses', { ...options, body: warehouse })
  }

  update(warehouseId: string, changes: WarehouseUpdateRequest, options?: RequestOptions): Promise<Warehouse> {
    return this.transport.one('PUT', id('/warehouses', warehouseId), { ...options, body: changes })
  }

  delete(warehouseId: string, options?: RequestOptions): Promise<void> {
    return this.transport.remove(id('/warehouses', warehouseId), options)
  }
}

/** Carriers available in Shipink. */
export class Carriers {
  /** @internal */
  constructor(private readonly transport: Transport) {}

  list(options?: RequestOptions): Promise<Carrier[]> {
    return this.transport.list('GET', '/carriers', options)
  }
}

/** Services the carriers offer. */
export class CarrierServices {
  /** @internal */
  constructor(private readonly transport: Transport) {}

  /**
   * @param params.carrierId Only this carrier's services, e.g. `sendeo`. The API's own spelling,
   *   `carrier_id`, works too.
   */
  list(
    params: { carrierId?: string; carrier_id?: string } = {},
    options?: RequestOptions,
  ): Promise<CarrierService[]> {
    const carrierId = params.carrierId ?? params.carrier_id
    const query = carrierId ? `?carrier_id=${encodeURIComponent(carrierId)}` : ''
    return this.transport.list('GET', `/carrier-services${query}`, options)
  }
}

/** Carrier accounts linked to your Shipink account. */
export class CarrierAccounts {
  /** @internal */
  constructor(private readonly transport: Transport) {}

  /** One page of carrier accounts. */
  list(params?: ListParams, options?: RequestOptions): Promise<Page<CarrierAccount>> {
    return this.transport.page('/carrier-accounts', params, {}, options)
  }

  /** Every carrier account, fetched page by page as you iterate. */
  all(options?: RequestOptions): AsyncGenerator<CarrierAccount, void, undefined> {
    return this.transport.all('/carrier-accounts', {}, options)
  }
}

/** Payment cards. A card id is needed to create shipments on Shipink agreements. */
export class Cards {
  /** @internal */
  constructor(private readonly transport: Transport) {}

  /** One page of cards. */
  list(params?: ListParams, options?: RequestOptions): Promise<Page<Card>> {
    return this.transport.page('/cards', params, {}, options)
  }

  /** Every card, fetched page by page as you iterate. */
  all(options?: RequestOptions): AsyncGenerator<Card, void, undefined> {
    return this.transport.all('/cards', {}, options)
  }
}
