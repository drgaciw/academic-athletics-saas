import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'

export type FetchHandler = (request: Request) => Response | Promise<Response>

export interface StartNodeServerOptions {
  forceStart?: boolean
  hostname?: string
  /**
   * Maximum allowed request body size in bytes.
   * @default 1048576 (1 MiB)
   */
  maxBodyBytes?: number
  /**
   * Node HTTP server headersTimeout in milliseconds.
   * @default 15000
   */
  headersTimeout?: number
  /**
   * Node HTTP server requestTimeout in milliseconds.
   * @default 30000
   */
  requestTimeout?: number
  /**
   * Node HTTP server keepAliveTimeout in milliseconds.
   * @default 5000
   */
  keepAliveTimeout?: number
}

const DEFAULT_MAX_BODY_BYTES = 1_048_576 // 1 MiB
const DEFAULT_HEADERS_TIMEOUT = 15_000
const DEFAULT_REQUEST_TIMEOUT = 30_000
const DEFAULT_KEEP_ALIVE_TIMEOUT = 5_000

const VALID_HOST_REGEX = /^(?:[a-zA-Z0-9._-]+|\[[0-9a-fA-F:]+\])(?::(\d{1,5}))?$/

class PayloadTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`Request body exceeds maximum allowed size of ${maxBytes} bytes`)
    this.name = 'PayloadTooLargeError'
  }
}

/**
 * Determines whether a Hono service should bind a Node.js HTTP listener.
 * Skips under Jest, Bun (which serves `export default { port, fetch }`), and Vercel serverless.
 */
export function shouldStartNodeServer(
  env: Record<string, string | undefined> = process.env
): boolean {
  if (env.JEST_WORKER_ID !== undefined) return false
  if (env.VERCEL === '1') return false
  if (typeof globalThis === 'object' && 'Bun' in globalThis) return false
  return true
}

function isValidHostHeader(host: string): boolean {
  if (!host || host.length > 255) return false
  const match = VALID_HOST_REGEX.exec(host)
  if (!match) return false
  if (match[1] !== undefined) {
    const portNum = Number(match[1])
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return false
    }
  }
  return true
}

function buildHeaders(req: IncomingMessage): Headers {
  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue
    if (Array.isArray(value)) {
      for (const item of value) {
        headers.append(key, item)
      }
    } else {
      headers.set(key, value)
    }
  }
  return headers
}

function sendJsonError(
  res: ServerResponse,
  statusCode: number,
  code: string,
  message: string,
  closeConnection = false
): void {
  if (res.headersSent) {
    if (!res.writableEnded && !res.destroyed) {
      res.end()
    }
    return
  }
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json')
  if (closeConnection) {
    res.setHeader('Connection', 'close')
  }
  res.end(
    JSON.stringify({
      error: {
        code,
        message,
      },
    })
  )
}

function readBody(req: IncomingMessage, maxBodyBytes: number): Promise<Buffer | undefined> {
  if (req.method === 'GET' || req.method === 'HEAD') {
    return Promise.resolve(undefined)
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let totalBytes = 0
    let exceeded = false

    const cleanup = () => {
      req.off('data', onData)
      req.off('end', onEnd)
      req.off('error', onError)
    }

    const onData = (chunk: Buffer | string) => {
      if (exceeded) return
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      totalBytes += buf.byteLength
      if (totalBytes > maxBodyBytes) {
        exceeded = true
        chunks.length = 0
        cleanup()
        req.pause()
        reject(new PayloadTooLargeError(maxBodyBytes))
        return
      }
      chunks.push(buf)
    }

    const onEnd = () => {
      cleanup()
      resolve(chunks.length > 0 ? Buffer.concat(chunks) : undefined)
    }

    const onError = (err: Error) => {
      cleanup()
      reject(err)
    }

    req.on('data', onData)
    req.on('end', onEnd)
    req.on('error', onError)
  })
}

async function sendResponse(res: ServerResponse, webRes: Response): Promise<void> {
  res.statusCode = webRes.status
  res.statusMessage = webRes.statusText

  webRes.headers.forEach((value, key) => {
    if (key.toLowerCase() === 'set-cookie') return
    res.setHeader(key, value)
  })

  const setCookies =
    typeof webRes.headers.getSetCookie === 'function' ? webRes.headers.getSetCookie() : []
  if (setCookies.length > 0) {
    res.setHeader('set-cookie', setCookies)
  } else {
    const singleCookie = webRes.headers.get('set-cookie')
    if (singleCookie) {
      res.setHeader('set-cookie', singleCookie)
    }
  }

  if (!webRes.body) {
    res.end()
    return
  }

  res.flushHeaders()

  const reader = webRes.body.getReader()
  let aborted = false

  const onClose = () => {
    if (!res.writableEnded) {
      aborted = true
      reader.cancel().catch(() => {})
    }
  }

  res.once('close', onClose)

  try {
    while (!aborted) {
      const { done, value } = await reader.read()
      if (done || aborted || res.writableEnded || res.destroyed) {
        break
      }
      if (value && value.byteLength > 0) {
        const canContinue = res.write(value)
        if (!canContinue && !aborted && !res.destroyed) {
          await new Promise<void>((resolve) => {
            const onDrainOrClose = () => {
              res.off('drain', onDrainOrClose)
              res.off('close', onDrainOrClose)
              resolve()
            }
            res.once('drain', onDrainOrClose)
            res.once('close', onDrainOrClose)
          })
        }
      }
    }
  } finally {
    res.off('close', onClose)
    try {
      reader.releaseLock()
    } catch {
      // ignore if already released
    }
    if (!res.writableEnded && !res.destroyed) {
      res.end()
    }
  }
}

/**
 * Starts a minimal Node.js HTTP server wrapping a Web Fetch handler (such as Hono's `app.fetch`).
 * Returns `null` when skipped by environment guards (Jest, Bun, Vercel serverless).
 */
export function startNodeServer(
  fetchHandler: FetchHandler,
  port: number,
  options: StartNodeServerOptions = {}
): Server | null {
  if (!options.forceStart && !shouldStartNodeServer()) {
    return null
  }

  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES

  const server = createServer(async (req, res) => {
    try {
      const rawHost = req.headers.host
      const host = rawHost !== undefined ? rawHost : `localhost:${port}`
      if (!isValidHostHeader(host)) {
        sendJsonError(res, 400, 'BAD_REQUEST', 'Invalid Host header')
        return
      }

      let url: string
      try {
        url = new URL(req.url || '/', `http://${host}`).toString()
      } catch {
        sendJsonError(res, 400, 'BAD_REQUEST', 'Invalid request URL')
        return
      }

      const contentLengthRaw = req.headers['content-length']
      if (contentLengthRaw !== undefined) {
        const parsedLength = Number(
          Array.isArray(contentLengthRaw) ? contentLengthRaw[0] : contentLengthRaw
        )
        if (Number.isFinite(parsedLength) && parsedLength > maxBodyBytes) {
          sendJsonError(
            res,
            413,
            'PAYLOAD_TOO_LARGE',
            `Request body exceeds maximum allowed size of ${maxBodyBytes} bytes`,
            true
          )
          return
        }
      }

      const body = await readBody(req, maxBodyBytes)
      const request = new Request(url, {
        method: req.method || 'GET',
        headers: buildHeaders(req),
        body: body ? new Uint8Array(body) : undefined,
      })
      const webRes = await fetchHandler(request)
      await sendResponse(res, webRes)
    } catch (err) {
      if (err instanceof PayloadTooLargeError) {
        sendJsonError(res, 413, 'PAYLOAD_TOO_LARGE', err.message, true)
        return
      }

      if (res.headersSent) {
        if (!res.writableEnded && !res.destroyed) {
          res.end()
        }
        return
      }

      const message =
        process.env.NODE_ENV === 'production'
          ? 'An unexpected error occurred'
          : err instanceof Error
            ? err.message
            : 'Unexpected server error'

      sendJsonError(res, 500, 'INTERNAL_SERVER_ERROR', message)
    }
  })

  server.headersTimeout = options.headersTimeout ?? DEFAULT_HEADERS_TIMEOUT
  server.requestTimeout = options.requestTimeout ?? DEFAULT_REQUEST_TIMEOUT
  server.keepAliveTimeout = options.keepAliveTimeout ?? DEFAULT_KEEP_ALIVE_TIMEOUT

  server.listen(port, options.hostname)
  return server
}
