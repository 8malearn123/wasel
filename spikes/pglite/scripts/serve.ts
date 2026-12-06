// Static server for dist-web/<variant>, mounted at /v2/, behaving like
// Vercel's CDN for what matters here:
//   - brotli (else gzip) ONLY for compressible types; Vercel's list includes
//     javascript, json, wasm and tar, but NOT application/octet-stream
//     (pglite.data) or already-compressed application/gzip;
//   - hashed /v2/assets/* are immutable for a year, index.html revalidates;
//   - application/wasm for .wasm (needed by WebAssembly.compileStreaming).
// Optional global bandwidth cap (bytes/s) to simulate a real network, and
// optional HTTPS with a throwaway self-signed certificate: browsers only
// offer brotli over HTTPS (WebKit sends `gzip, deflate` over plain HTTP).
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createServer as createHttpsServer, type Server as HttpsServer } from 'node:https'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import { createHash, X509Certificate } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.tar': 'application/x-tar',
  '.gz': 'application/gzip',
  '.data': 'application/octet-stream',
}
const COMPRESSIBLE = new Set(['text/html; charset=utf-8', 'text/javascript; charset=utf-8', 'application/json', 'application/wasm', 'application/x-tar'])

export interface ServeOptions {
  root: string
  port?: number
  /** Global bandwidth cap in bytes per second (0 = unlimited). */
  bytesPerSecond?: number
  /** Brotli quality used for compressible responses (cached on disk). */
  brotliQuality?: number
  /** Serve over HTTPS with a self-signed certificate (clients must ignore cert errors). */
  https?: boolean
  /** Called once per response with what went over the wire (body bytes, no headers). */
  onResponse?: (entry: ResponseLog) => void
}

export interface ResponseLog {
  path: string
  type: string
  encoding: string | null
  acceptEncoding: string
  bytes: number
}

let certCache: { key: Buffer; cert: Buffer; spki: string } | undefined

/**
 * One throwaway certificate per process. `spki` is the base64 SHA-256 of its
 * public key, for Chromium's --ignore-certificate-errors-spki-list: with it
 * the certificate counts as valid, so (unlike with ignoreHTTPSErrors alone)
 * responses go into the HTTP cache.
 */
function selfSignedCert() {
  if (certCache) return certCache
  const dir = mkdtempSync(join(tmpdir(), 'pixa-spike-cert-'))
  try {
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
      '-subj', '/CN=localhost',
      '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
      '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem'),
    ], { stdio: 'ignore' })
    const cert = readFileSync(join(dir, 'cert.pem'))
    const der = new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' })
    certCache = { key: readFileSync(join(dir, 'key.pem')), cert, spki: createHash('sha256').update(der).digest('base64') }
    return certCache
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Shared token bucket: all open responses split the bandwidth. */
function makeThrottle(bytesPerSecond: number) {
  const queue: { buf: Buffer; offset: number; write: (b: Buffer) => void; done: () => void }[] = []
  let timer: NodeJS.Timeout | undefined
  const TICK = 10
  const tick = () => {
    let budget = (bytesPerSecond * TICK) / 1000
    while (budget > 0 && queue.length) {
      const share = Math.max(1, Math.floor(budget / queue.length))
      for (const item of [...queue]) {
        const n = Math.min(share, item.buf.length - item.offset)
        item.write(item.buf.subarray(item.offset, item.offset + n))
        item.offset += n
        budget -= n
        if (item.offset >= item.buf.length) {
          queue.splice(queue.indexOf(item), 1)
          item.done()
        }
        if (budget <= 0) break
      }
    }
    if (!queue.length && timer) {
      clearInterval(timer)
      timer = undefined
    }
  }
  return (buf: Buffer, write: (b: Buffer) => void, done: () => void) => {
    queue.push({ buf, offset: 0, write, done })
    if (!timer) timer = setInterval(tick, TICK)
  }
}

const memo = new Map<string, Buffer>()

/** brotli (quality 11 by default) or gzip -9, cached on disk by content hash. */
export function compressCached(body: Buffer, enc: 'br' | 'gzip', cacheDir: string, quality = 11): Buffer {
  const key = `${createHash('sha1').update(body).digest('hex')}.${enc}${enc === 'br' ? quality : ''}`
  if (memo.has(key)) return memo.get(key)!
  mkdirSync(cacheDir, { recursive: true })
  const p = join(cacheDir, key)
  let out: Buffer
  if (existsSync(p)) out = readFileSync(p)
  else {
    out =
      enc === 'br'
        ? brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: quality, [constants.BROTLI_PARAM_SIZE_HINT]: body.length } })
        : gzipSync(body, { level: 9 })
    writeFileSync(p, out)
  }
  memo.set(key, out)
  return out
}

export function serve(
  opts: ServeOptions,
): Promise<{ server: Server | HttpsServer; url: string; spki: string | null; close: () => Promise<void> }> {
  const cacheDir = join(opts.root, '..', '.compressed-cache')
  const quality = opts.brotliQuality ?? 11
  const compressed = (_file: string, body: Buffer, enc: 'br' | 'gzip') => compressCached(body, enc, cacheDir, quality)
  const throttle = opts.bytesPerSecond ? makeThrottle(opts.bytesPerSecond) : null

  const handler = (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (!url.pathname.startsWith('/v2/') && url.pathname !== '/v2') {
      res.writeHead(404).end('not found')
      return
    }
    let rel = normalize(decodeURIComponent(url.pathname.slice('/v2'.length)) || '/')
    if (rel.includes('..')) {
      res.writeHead(400).end()
      return
    }
    let file = join(opts.root, rel)
    if (!existsSync(file) || statSync(file).isDirectory()) {
      // SPA fallback, except for missing assets (plan 2.2: 404, not HTML).
      if (rel.startsWith('/assets/')) {
        res.writeHead(404).end('missing asset')
        return
      }
      file = join(opts.root, 'index.html')
      rel = '/index.html'
    }
    const type = TYPES[extname(file)] ?? 'application/octet-stream'
    let body: Buffer = readFileSync(file)
    const headers: Record<string, string> = {
      'content-type': type,
      'cache-control': rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate',
      vary: 'accept-encoding',
    }
    const accept = String(req.headers['accept-encoding'] ?? '')
    if (COMPRESSIBLE.has(type)) {
      if (/\bbr\b/.test(accept)) {
        body = compressed(file, body, 'br')
        headers['content-encoding'] = 'br'
      } else if (/\bgzip\b/.test(accept)) {
        body = compressed(file, body, 'gzip')
        headers['content-encoding'] = 'gzip'
      }
    }
    headers['content-length'] = String(body.length)
    res.writeHead(200, headers)
    opts.onResponse?.({
      path: rel,
      type,
      encoding: headers['content-encoding'] ?? null,
      acceptEncoding: accept,
      bytes: req.method === 'HEAD' ? 0 : body.length,
    })
    if (req.method === 'HEAD') return res.end()
    if (!throttle) return res.end(body)
    throttle(body, (chunk) => res.write(chunk), () => res.end())
  }
  const tls = opts.https ? selfSignedCert() : undefined
  const server: Server | HttpsServer = tls ? createHttpsServer({ key: tls.key, cert: tls.cert }, handler) : createServer(handler)
  return new Promise((resolve) => {
    server.listen(opts.port ?? 0, '127.0.0.1', () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      resolve({
        server,
        url: `${tls ? 'https' : 'http'}://127.0.0.1:${port}/v2/`,
        spki: tls?.spki ?? null,
        close: () =>
          new Promise<void>((r) => {
            server.close(() => r())
            server.closeAllConnections()
          }),
      })
    })
  })
}

// CLI: npx tsx scripts/serve.ts [variant] [port]
if (import.meta.url === `file://${process.argv[1]}`) {
  const variant = process.argv[2] ?? 'v061'
  const root = new URL(`../dist-web/${variant}`, import.meta.url).pathname
  const s = await serve({ root, port: Number(process.argv[3] ?? 4173), https: process.argv.includes('--https') })
  console.log(`serving ${root} at ${s.url}`)
}
