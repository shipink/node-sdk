/** Error codes the API documents in `meta.code`. */
export const ErrorCode = {
  InvalidInput: 'INVALID_INPUT',
  NotFound: 'NOT_FOUND',
  /** One of your own carrier accounts has wrong credentials; the message names the carrier. */
  CredentialsInvalid: 'CREDENTIALS_INVALID',
  /** The carrier is unreachable. No shipment was created and any charge was reverted. */
  CarrierUnavailable: 'CARRIER_UNAVAILABLE',
  /** The carrier did not answer in time. No shipment was created and any charge was reverted. */
  CarrierRequestTimeout: 'SHIPMENT_CARRIER_REQUEST_TIMEOUT',
} as const

/** One entry of `meta.details`. */
export interface ErrorDetail {
  /** The field that failed, or `carrier_error` for a message that comes from the carrier. */
  field: string
  error: string
}

/** The API answered with an error. */
export class ShipinkError extends Error {
  /** HTTP status of the answer. */
  readonly status: number
  /**
   * Stable, machine-readable code (see {@link ErrorCode}). Branch on this, not on `message`,
   * which is localized. Undefined when the answer carried none.
   */
  readonly code: string | undefined
  /** Field-level errors. */
  readonly details: ErrorDetail[]
  /** Start of the raw answer, for diagnostics. */
  readonly body: string | undefined

  constructor(status: number, code: string | undefined, message: string, details: ErrorDetail[] = [], body?: string) {
    super(message)
    this.name = 'ShipinkError'
    this.status = status
    this.code = code
    this.details = details
    this.body = body
  }

  /** True when the API says nothing happened and the same request can be sent again. */
  get retryable(): boolean {
    return this.code === ErrorCode.CarrierUnavailable || this.code === ErrorCode.CarrierRequestTimeout
  }

  /** The carrier's own message, when the error came from the carrier. Worth showing to the user. */
  get carrierError(): string | undefined {
    return this.details.find((d) => d.field === 'carrier_error')?.error
  }
}

/** Signing in failed: wrong username or password, or the account cannot sign in. */
export class ShipinkAuthError extends ShipinkError {
  constructor(status: number, code: string | undefined, message: string, body?: string) {
    super(status, code, message, [], body)
    this.name = 'ShipinkAuthError'
  }
}

/**
 * The SDK's own time limit ran out (not your AbortSignal). The request is never repeated
 * automatically, because it may have been processed: check before sending it again.
 */
export class ShipinkTimeoutError extends Error {
  readonly method: string
  readonly path: string
  readonly timeoutMs: number

  constructor(method: string, path: string, timeoutMs: number) {
    super(
      `Shipink did not answer ${method} ${path} within ${timeoutMs} ms. ` +
        'The request may still have been processed; check before sending it again.',
    )
    this.name = 'ShipinkTimeoutError'
    this.method = method
    this.path = path
    this.timeoutMs = timeoutMs
  }
}
