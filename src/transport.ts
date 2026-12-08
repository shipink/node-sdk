import { ShipinkAuthError, ShipinkError, ShipinkTimeoutError, type ErrorDetail } from './errors.js'
import type { ListParams, Page } from './types.js'

export const VERSION = '0.1.0'

export interface ShipinkOptions {
  /** Shipink panel login (e-mail). */
  username: string
  /** Shipink panel password. */
  password: string
  /**
   * `production` (default) is https://api.shipink.io, `test` is https://api.dev.shipink.io.
   * Real cards do not work in test; use the test cards from the docs.
   */
  environment?: 'production' | 'test'
  /** Overrides the API address of `environment`. */
  baseUrl?: string
  /** Time limit for one request. Default 30 000. */
  timeoutMs?: number
  /**
   * Time limit for creating a shipment. The API waits for the carrier for up to 45 seconds,
   * so keep this above that. Default 60 000.
   */
  shipmentTimeoutMs?: number
  /**
   * How many times a request is repeated when that is safe: reads that fail on the network or at
   * the gateway, and any request the API answers with a retryable code. Default 2; 0 turns it off.
   */
  maxRetries?: number
  /** Your own `fetch` (proxy, tracing, tests). Defaults to the global one. */
  fetch?: typeof fetch
  /** @internal */
  now?: () => number
  /** @internal */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
}

/** Options every call accepts. */
export interface RequestOptions {
  /** Cancels the call. */
  signal?: AbortSignal
}

interface Meta {
  status?: number
  code?: string
  message?: string
  total?: number
  details?: ErrorDetail[]
}

interface Envelope {
  success?: boolean
  meta?: Meta
  data?: unknown
  // other error shapes of the API and its gateway
  message?: string
  error?: string
  error_description?: string
}

interface TokenBody {
  access_token?: string
  refresh_token?: string
  expires_in?: number
}

interface SendOptions extends RequestOptions {
  body?: unknown
  timeoutMs?: number
  language?: string
}

interface Result<T> {
  data: T | undefined
  total: number | undefined
}

/** Sends requests: token, time limit, retries, and turning answers into data or errors. */
export class Transport {
  readonly shipmentTimeoutMs: number
  private readonly baseUrl: string
  private readonly username: string
  private readonly password: string
  private readonly timeoutMs: number
  private readonly maxRetries: number
  private readonly fetchFn: typeof fetch
  private readonly now: () => number
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>

  private accessToken: string | undefined
  private refreshToken: string | undefined
  private expiresAt = 0
  private renewing: Promise<string> | undefined

  constructor(options: ShipinkOptions) {
    if (!options?.username || !options.password) {
      throw new TypeError('Shipink: username and password are required.')
    }
    this.username = options.username
    this.password = options.password
    this.baseUrl = (
      options.baseUrl ?? (options.environment === 'test' ? 'https://api.dev.shipink.io' : 'https://api.shipink.io')
    ).replace(/\/+$/, '')
    this.timeoutMs = options.timeoutMs ?? 30_000
    this.shipmentTimeoutMs = options.shipmentTimeoutMs ?? 60_000
    this.maxRetries = options.maxRetries ?? 2
    this.fetchFn = options.fetch ?? ((input, init) => globalThis.fetch(input, init))
    this.now = options.now ?? Date.now
    this.sleep = options.sleep ?? defaultSleep
  }

  // ─── What the resources call ──────────────────────────────────────────────

  /** A call that must return an object. */
  async one<T>(method: string, path: string, options: SendOptions = {}): Promise<T> {
    const { data } = await this.send<T>(method, path, options)
    if (data === undefined || data === null) {
      throw new ShipinkError(200, undefined, `Shipink answered ${path} without data.`)
    }
    return data
  }

  async list<T>(method: string, path: string, options: SendOptions = {}): Promise<T[]> {
    const { data } = await this.send<T[]>(method, path, options)
    return data ?? []
  }

  async remove(path: string, options: RequestOptions = {}): Promise<void> {
    await this.send('DELETE', path, options)
  }

  async page<T>(
    path: string,
    params: ListParams = {},
    filter: Record<string, string | undefined> = {},
    options: RequestOptions = {},
  ): Promise<Page<T>> {
    const page = params.page ?? 1
    const limit = params.limit ?? 10
    if (!Number.isInteger(page) || page < 1) throw new RangeError('Shipink: pages start at 1.')
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new RangeError('Shipink: limit must be between 1 and 100.')
    }

    const query = new URLSearchParams({ page: String(page), limit: String(limit) })
    for (const [key, value] of Object.entries(filter)) if (value) query.set(key, value)

    const { data, total } = await this.send<T[]>('GET', `${path}?${query}`, options)
    const items = data ?? []
    const hasMore = items.length > 0 && (total !== undefined ? page * limit < total : items.length >= limit)
    return { items, total, page, limit, hasMore }
  }

  /** Walks every page. */
  async *all<T>(
    path: string,
    filter: Record<string, string | undefined> = {},
    options: RequestOptions = {},
  ): AsyncGenerator<T, void, undefined> {
    for (let page = 1; ; page++) {
      const result = await this.page<T>(path, { page, limit: 100 }, filter, options)
      yield* result.items
      if (!result.hasMore) return
    }
  }

  // ─── Core ─────────────────────────────────────────────────────────────────

  private async send<T>(method: string, path: string, options: SendOptions): Promise<Result<T>> {
    const body = options.body === undefined ? undefined : JSON.stringify(options.body)
    const timeoutMs = options.timeoutMs ?? this.timeoutMs
    const isRead = method === 'GET'
    let reauthenticated = false

    for (let attempt = 0; ; attempt++) {
      // A call that is already cancelled sends nothing, not even a login.
      if (options.signal?.aborted) throw abortReason(options.signal)
      const token = await this.token()

      let status: number
      let text: string
      try {
        ;({ status, text } = await this.raw(method, path, token, body, timeoutMs, options.language, options.signal))
      } catch (error) {
        // A read that failed on the network is always safe to repeat.
        // A timeout or the caller's cancellation is not repeated.
        const network = !(error instanceof ShipinkTimeoutError) && !options.signal?.aborted
        if (!(isRead && network && attempt < this.maxRetries)) throw error
        await this.sleep(backoff(attempt), options.signal)
        continue
      }

      if (status === 401 && !reauthenticated) {
        // The token was rejected before its time: get a new one and try once more.
        reauthenticated = true
        if (this.accessToken === token) this.accessToken = undefined
        attempt--
        continue
      }

      const parsed = parse(text)
      if (status >= 200 && status < 300 && !(isEnvelope(parsed) && parsed.success === false)) {
        if (parsed === undefined && text.trim() !== '') {
          // A proxy's HTML page with a 200, for example.
          throw new ShipinkError(status, undefined, 'Shipink answered with something that is not JSON.', [], snippet(text))
        }
        // Answers are wrapped as {success, meta, data}. The docs show some of them unwrapped,
        // so a body that is not a wrapper is the data itself.
        if (isEnvelope(parsed)) return { data: parsed.data as T | undefined, total: parsed.meta?.total }
        return { data: parsed as T | undefined, total: undefined }
      }

      const error = toError(status, parsed, text)
      const gateway = status === 502 || status === 503 || status === 504
      if (attempt < this.maxRetries && (error.retryable || (isRead && gateway))) {
        await this.sleep(backoff(attempt), options.signal)
        continue
      }
      throw error
    }
  }

  /** One HTTP exchange: status and the whole body. */
  private async raw(
    method: string,
    path: string,
    token: string | undefined,
    body: string | undefined,
    timeoutMs: number,
    language?: string,
    signal?: AbortSignal,
  ): Promise<{ status: number; text: string }> {
    if (signal?.aborted) throw abortReason(signal)

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': `shipink-node/${VERSION}`,
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (token) headers.Authorization = `Bearer ${token}`
    if (language) headers['X-Language'] = language

    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, timeoutMs)
    const onAbort = () => controller.abort()
    signal?.addEventListener('abort', onAbort, { once: true })

    try {
      const response = await this.fetchFn(this.baseUrl + path, { method, headers, body, signal: controller.signal })
      return { status: response.status, text: await response.text() }
    } catch (error) {
      if (signal?.aborted) throw abortReason(signal)
      if (timedOut) throw new ShipinkTimeoutError(method, path, timeoutMs)
      throw error
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
  }

  // ─── Token ────────────────────────────────────────────────────────────────

  /**
   * Logs in once, keeps the token, and renews it shortly before it expires. Calls that arrive
   * during a renewal share it instead of starting their own.
   */
  private token(): Promise<string> | string {
    if (this.accessToken && this.now() < this.expiresAt) return this.accessToken
    return (this.renewing ??= this.renew().finally(() => {
      this.renewing = undefined
    }))
  }

  private async renew(): Promise<string> {
    let token: TokenBody | undefined
    if (this.refreshToken) {
      try {
        token = await this.requestToken({ refresh_token: this.refreshToken })
      } catch (error) {
        if (!(error instanceof ShipinkAuthError)) throw error // network, timeout, or the login service is down
        // The refresh token expired too: full login, and do not offer it again.
        this.refreshToken = undefined
      }
    }
    token ??= await this.requestToken({ username: this.username, password: this.password })

    const lifetime = token.expires_in && token.expires_in > 0 ? token.expires_in : 300
    const margin = Math.min(60, lifetime / 2)
    this.accessToken = token.access_token
    this.refreshToken = token.refresh_token
    this.expiresAt = this.now() + (lifetime - margin) * 1000
    return token.access_token!
  }

  private async requestToken(payload: Record<string, string>): Promise<TokenBody> {
    const { status, text } = await this.raw('POST', '/token', undefined, JSON.stringify(payload), this.timeoutMs)
    const parsed = parse(text)
    const envelope = isObject(parsed) ? (parsed as Envelope) : {}
    const token = (isObject(envelope.data) ? envelope.data : envelope) as TokenBody
    if (status >= 200 && status < 300 && token.access_token) return token

    // /token speaks OAuth: {"error": "invalid_grant", "error_description": "..."}.
    const code = envelope.error ?? envelope.meta?.code
    const message =
      envelope.error_description || envelope.meta?.message || envelope.message || `Shipink login failed with HTTP ${status}.`
    // Only these say the credentials were turned down. A 5xx or 429 says nothing about them.
    if (status === 400 || status === 401 || status === 403) {
      throw new ShipinkAuthError(status, code, message, snippet(text))
    }
    throw new ShipinkError(status, code, message, [], snippet(text))
  }
}

function backoff(attempt: number): number {
  return 1000 * 2 ** attempt
}

function parse(text: string): unknown {
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined // gateway error pages are not JSON
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isEnvelope(value: unknown): value is Envelope {
  return isObject(value) && ('success' in value || 'meta' in value || 'data' in value)
}

function toError(status: number, parsed: unknown, text: string): ShipinkError {
  const body: Envelope = isObject(parsed) ? parsed : {}
  return new ShipinkError(
    status,
    body.meta?.code ?? body.error,
    body.meta?.message || body.message || body.error_description || `Shipink request failed with HTTP ${status}.`,
    Array.isArray(body.meta?.details) ? body.meta.details : [],
    snippet(text),
  )
}

function snippet(text: string): string | undefined {
  return text ? text.slice(0, 2048) : undefined
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('This operation was aborted', 'AbortError')
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortReason(signal))
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortReason(signal!))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}
