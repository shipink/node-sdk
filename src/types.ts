// Types mirror the API's JSON: same field names, dates as ISO 8601 strings.

/** Keeps editor suggestions for the known values while accepting new ones from the API. */
type Open<T extends string> = T | (string & {})

/** `Sender` (default), `Recipient`, or cash on delivery collected in cash / by card. */
export type PaymentType = 'Sender' | 'Recipient' | 'CODCash' | 'CODCredit'
/** `outgoing`: standard delivery. `incoming`: return shipment. */
export type Direction = 'outgoing' | 'incoming'
/** `DDP`: the sender pays duties and taxes. `DAP`: the recipient pays them. */
export type Incoterm = 'DDP' | 'DAP'
/** `shipink`: Shipink's agreement, charged to your balance or card. `user`: your own carrier contract. */
export type Provider = Open<'shipink' | 'user'>
export type TrackingStatusCode = Open<
  | 'pending' // created, not yet handed to the carrier
  | 'in-transit'
  | 'in-delivery' // out for delivery
  | 'delayed' // an attempt failed or it waits at a branch; delivery continues
  | 'delivered'
  | 'undelivered' // lost or cannot be delivered to either party (final)
  | 'returned'
  | 'canceled'
  | 'unknown' // carrier status not yet mapped
>

// ─── Common ─────────────────────────────────────────────────────────────────

export interface Address {
  street?: string
  /** District, e.g. `Maltepe`. */
  city?: string
  city_code?: string
  /** Province, e.g. `İstanbul`. */
  state?: string
  state_code?: string
  zip?: string
  country?: string
  /** ISO 3166-1 alpha-2, e.g. `TR`. */
  country_code?: string
  tax_id?: string
  external_id?: string | null
  /** Address validation status. */
  status?: string
}

export interface Email {
  main?: string
  work?: string
}

export interface Phone {
  /** With country code, e.g. `905321234567`. */
  main?: string
  work?: string
  cell?: string
  code?: string
}

export interface Dimensions {
  length?: number
  width?: number
  height?: number
}

/** One parcel. Send the dimensions too: volumetric weight usually decides the price. */
export interface Package {
  weight: number
  weight_unit: 'kg' | 'lb'
  length?: number
  width?: number
  height?: number
  dimension_unit?: 'cm' | 'in'
}

export interface PaymentTypeSupport {
  sender?: boolean
  recipient?: boolean
  cod_cash?: boolean
  cod_credit?: boolean
}

export interface ListParams {
  /** Starts at 1. */
  page?: number
  /** 1–100, default 10. */
  limit?: number
}

/** One page of a list. */
export interface Page<T> {
  items: T[]
  /** Items across all pages, when the API reports it. */
  total?: number
  page: number
  limit: number
  /** Whether another page follows. */
  hasMore: boolean
}

// ─── Orders ─────────────────────────────────────────────────────────────────

export interface SalesChannel {
  /** Sales channel the order comes from, e.g. `shopify`. */
  id?: string
  /** Your sales channel account the order belongs to. */
  account_id?: string
  order_id?: string
  order_number?: string
  delivery_option?: string
  name?: string
  url?: string
  logo?: string
  mark_as_paid?: boolean
  brand_color?: string
  updated_at?: string
  use_carrier_tracking_page?: boolean
  use_carrier_shipment_id?: boolean
  readonly use_carrier_shipment_id_locked?: boolean
  is_marketplace?: boolean
}

export interface Customer {
  id?: string
  name: string
  company?: string
  tax_id?: string
  tax_office?: string
  email?: Email
  phone?: Phone
  address: Address
}

export interface OrderItem {
  id?: string
  sales_channel_item_id?: string
  sales_channel_product_id?: string
  sales_channel_product_variant_id?: string
  external_id?: string | null
  name: string
  quantity: number
  category?: string
  /** Unit price. */
  price: number
  total?: number
  /** Customs tariff number. */
  hs_code?: string
  /** Country of origin code. */
  origin?: string
  sku?: string
  image?: string
  weight?: number
  dimensions?: Dimensions
  status?: string
  discount?: number
  tax?: number
  tax_rate?: number
}

export interface OrderPayment {
  method?: Open<'credit-card' | 'bank-transfer' | 'cash-on-delivery'>
  status?: Open<'pending' | 'completed' | 'unknown'>
  /** Cash on delivery only: collected in cash or by card. */
  type?: Open<'cash' | 'credit-card'>
}

export interface OrderBilling {
  id?: string
  name?: string
  surname?: string
  company?: string
  email?: string
  phone?: string
  tax_id?: string
  sub_total?: number
  /** Shipping fee, excluding VAT. */
  shipping?: number
  /** VAT rate (%) for `shipping`. 20 when omitted. */
  shipping_tax_rate?: number
  tax?: number
  discount?: number
  total?: number
  currency?: string
  external_id?: string | null
  address?: Address
  invoice_status?: string
}

export interface OrderCreateRequest {
  sales_channel?: SalesChannel
  customer: Customer
  items: OrderItem[]
  note?: string
  language?: string
  /** e.g. `TRY`. */
  currency: string
  price: number
  payment?: OrderPayment
  billing?: OrderBilling
  /** ISO 8601. */
  placed_at?: string
}

export interface OrderUpdateRequest {
  customer?: Customer
  items?: OrderItem[]
  note?: string
  currency?: string
  price?: number
}

export interface Order extends OrderCreateRequest {
  id: string
  user_id?: string
  status?: string
  /** The docs leave the shape of these open. */
  shipments?: unknown[]
  activities?: unknown[]
  created_at?: string
  updated_at?: string
  deleted_at?: string | null
}

// ─── Shipments ──────────────────────────────────────────────────────────────

export interface SalesInvoice {
  id?: string
  no?: string
  /** ISO 8601. */
  date?: string
  url?: string
}

/** Carrier-side identifiers and settings of a shipment. */
export interface ShipmentCarrier {
  /** The carrier's own number. */
  shipment_id?: string
  tracking_url?: string
  invoice_id?: string
  waybill_id?: string
  carrier_id?: string
  carrier_service_id?: string
  carrier_account_id?: string
  shipment_type?: string
  language?: string
  settings?: {
    system_account?: boolean
    denominator?: number
    is_marketplace?: boolean
    label_id_range?: string
    label_support?: boolean
    return_support?: boolean
    payment_type?: PaymentTypeSupport
  }
}

/** Sender or recipient of a shipment. */
export interface ShipmentParty {
  id?: string
  name?: string
  tax_id?: string
  tax_office?: string
  company?: string
  email?: Email
  phone?: Phone
  address?: Address
  return_address?: Address
}

export interface ShipmentItem {
  id?: string
  name?: string
  category?: string
  quantity?: number
  unit_price?: number
  origin?: string
  hs_code?: string
  sku?: string
  weight?: number
  dimensions?: Dimensions
}

export interface ShipmentTracking {
  /** Tracking number: pass it to `trackings.get`. */
  id?: string
  url?: string
  estimated_delivery_at?: string | null
  updated_at?: string
  status?: TrackingStatusCode
}

export interface ShipmentRate {
  /** Estimated shipping price, excluding VAT. */
  estimated_price?: number
  estimated_weight?: number
  estimated_at?: string
  /** Price the carrier reported, excluding VAT. */
  actual_price?: number
  actual_weight?: number
  /** Heavy-load surcharge, excluding VAT. Only on Shipink agreements when one applies. */
  heavy_load_fee?: number
}

export interface ShipmentExtras {
  signature_confirmation?: string
  just_document?: boolean
  address_validation?: boolean
  night_delivery?: boolean
  saturday_delivery?: boolean
  has_alcohol?: boolean
  carbon_neutral?: boolean
}

export interface ShipmentLabel {
  id?: string
  /** `ready` once the label can be downloaded. */
  process?: string
  ready_at?: string
  /** Download link. Returns 404 until `process` is `ready`. */
  pdf?: string
  png?: string
  zpl?: string
}

export interface ShipmentDocument {
  labels?: ShipmentLabel[]
  customs_declaration?: { url?: string }
  sales_invoice?: SalesInvoice
  proforma?: unknown
  /** ETGB information form. Only for exports from Turkey. */
  etgb_form?: { url?: string }
}

/** Who pays, or what is collected on delivery. Set it on a shipment to make it cash on delivery. */
export interface ShipmentPayment {
  /** Defaults to the order currency. */
  currency?: string
  /** Amount to collect from the recipient. */
  amount?: number
  type?: PaymentType
}

export interface ShipmentCreateRequest {
  order_id: string
  /** `carrier_service.id` of the chosen rate. */
  carrier_service_id: string
  /** `carrier_account_id` of the chosen rate. */
  carrier_account_id: string
  warehouse_id: string
  /** `outgoing` when omitted. */
  direction?: Direction
  /** Required when the carrier account is a Shipink agreement (rate provider `shipink`). */
  card_id?: string
  packages: Package[]
  /** Set for a cash-on-delivery shipment; leave out for a normal sender-paid one. */
  payment?: ShipmentPayment
  /** International shipments only. */
  incoterm?: Incoterm
  sales_invoice?: SalesInvoice
  create_invoice?: boolean
  extras?: ShipmentExtras
}

export interface Shipment {
  id: string
  user_id?: string
  order_id?: string
  carrier?: ShipmentCarrier
  content?: string
  language?: string
  note?: string
  packages?: Package[]
  sender?: ShipmentParty
  recipient?: ShipmentParty
  items?: ShipmentItem[]
  payment?: ShipmentPayment
  customs?: { incoterm?: Incoterm; [key: string]: unknown }
  extras?: ShipmentExtras
  document?: ShipmentDocument
  tracking?: ShipmentTracking
  rate?: ShipmentRate
  direction?: Direction
  source?: string
  async?: boolean
  create_invoice?: boolean
  shipped_at?: string | null
  delivered_at?: string | null
  created_at?: string
  updated_at?: string
  deleted_at?: string | null
}

// ─── Rates ──────────────────────────────────────────────────────────────────

export interface RateRecipient {
  city?: string
  country_code: string
  state?: string
  state_code?: string
  zip?: string
}

export interface RateRequest {
  /**
   * Only list services that support these payment types. Use `CODCash` / `CODCredit` to find
   * cash-on-delivery services.
   */
  payment_type?: PaymentType[]
  packages: Package[]
  /** The API takes a list; put one recipient in it. */
  recipient: RateRecipient[]
  warehouse_id: string
  is_return?: boolean
  /** International shipments only. */
  incoterm?: Incoterm
  /** Set for marketplace orders (e.g. Trendyol) to get that marketplace's carrier account. */
  sales_channel_account_id?: string
}

export interface Rate {
  id: string
  carrier_id?: string
  /** Pass as `carrier_account_id` when creating the shipment. */
  carrier_account_id?: string
  carrier_service: {
    /** Pass as `carrier_service_id` when creating the shipment. */
    id: string
    name?: string
    /** Shipping price excluding VAT, in `currency`. 0 means "no price for this route". */
    price: number
    currency?: string
    /** Estimated delivery time in hours. */
    delivery_time?: number
    provider?: Provider
    is_marketplace?: boolean
    /** `price` in TRY, for USD/EUR-priced Shipink agreements. */
    price_try?: number
    /** Amount debited from your Shipink balance, in `currency`. Shipink agreements only. */
    charge?: number
    /** `charge` in TRY, for USD/EUR-priced Shipink agreements. */
    charge_try?: number
  }
  cheapest?: boolean
  fastest?: boolean
  /** Matches the delivery option the buyer chose at checkout. */
  customer_preference?: boolean
  /** True while label creation at this carrier is failing; consider another carrier. */
  carrier_degraded?: boolean
}

// ─── Trackings ──────────────────────────────────────────────────────────────

export interface TrackingStatus {
  code?: TrackingStatusCode
  detail?: string
  message?: string
  location?: string
  date?: string
  /** Raw status reported by the carrier. */
  carrier?: { code?: string; detail?: string; message?: string }
}

export interface Tracking {
  id?: string
  shipment_id?: string
  order_id?: string
  direction?: Direction
  carrier?: { shipment_id?: string; tracking_url?: string }
  /** Current status. */
  status?: TrackingStatus
  /** Every status so far. */
  history?: TrackingStatus[]
  delivery_planned_date?: string
  created_at?: string
  updated_at?: string
}

// ─── Address book ───────────────────────────────────────────────────────────

export interface AddressBilling {
  name?: string
  surname?: string
  phone?: string
  email?: string
  tax_id?: string
  company?: string
  external_id?: string | null
  address?: Address
}

/**
 * Body for creating or updating an address book entry. Creating needs `name` and an `address`
 * with street, city, state and country code. On update, only the fields you send are changed.
 */
export interface AddressBookRequest {
  name?: string
  company?: string
  tax_id?: string
  sales_channel_customer_id?: string
  phone?: Phone
  email?: Email
  address?: Address
  billing?: AddressBilling
}

export interface AddressBookEntry extends AddressBookRequest {
  id: string
  user_id?: string
}

export interface AddressListParams extends ListParams {
  name?: string
  /** Main phone number. */
  phone?: string
  /** Main e-mail address. */
  email?: string
}

// ─── Warehouses ─────────────────────────────────────────────────────────────

export interface Company {
  name?: string
  tax_id?: string
  tax_office?: string
}

export interface WarehouseCreateRequest {
  name: string
  person_name: string
  company?: Company
  phone: Phone
  email?: Email
  address: Address
}

export type WarehouseUpdateRequest = Partial<WarehouseCreateRequest>

/** A sender address. */
export interface Warehouse extends WarehouseCreateRequest {
  id: string
  user_id?: string
  default?: boolean
  created_at?: string
  updated_at?: string
  deleted_at?: string | null
}

// ─── Carriers ───────────────────────────────────────────────────────────────

export interface Carrier {
  id: string
  name?: string
  logo_url?: string
  phone?: string
  available_services?: string[]
}

export interface CarrierService {
  id: string
  carrier_id?: string
  name?: string
  /** Estimated delivery time in hours. */
  delivery_time?: number
  description?: string
  rate_endpoint_available?: boolean
  conditions?: {
    desi?: { min?: number; max?: number }
    location?: unknown[]
  }
}

export interface CarrierAccountService {
  id: string
  currency?: string
  label_support?: boolean
  return_support?: boolean
  payment_type?: PaymentTypeSupport
  /** Heavy-load surcharge brackets, excluding VAT. */
  heavy_load_fees?: { min_kg?: number; max_kg?: number; min_desi?: number; max_desi?: number; price?: number }[]
}

export interface CarrierAccount {
  id: string
  user_id?: string
  provider?: Provider
  carrier_id?: string
  description?: string
  warehouse_id?: string
  status?: Open<'active' | 'passive'>
  settings?: {
    is_marketplace?: boolean
    denominator?: number
    label?: { size?: string; note?: string }
  }
  carrier_services?: CarrierAccountService[]
  created_at?: string
  updated_at?: string
  deleted_at?: string | null
}

// ─── Cards ──────────────────────────────────────────────────────────────────

export interface Card {
  /** Pass as `card_id` when creating shipments on Shipink agreements. */
  id: string
  type?: string
  name?: string
  /** Masked card number. */
  card_number?: string
  expire_year?: string
  expire_month?: string
  holder_name?: string
  default?: boolean
}

// ─── Helpers ────────────────────────────────────────────────────────────────

/** False when the price is 0, which means "no price for this route", not free. */
export function hasPrice(rate: Rate): boolean {
  return rate.carrier_service.price > 0
}

/** True for a Shipink agreement, which needs a `card_id` on the shipment. */
export function requiresCard(rate: Rate): boolean {
  return rate.carrier_service.provider === 'shipink'
}

/** Whether the label can be downloaded. */
export function isLabelReady(label: ShipmentLabel): boolean {
  return label.process === 'ready'
}
