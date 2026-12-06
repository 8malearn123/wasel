// Markdown tables from results/browser-*.json (for docs/spikes/pglite.md).
//   npx tsx scripts/summarize-browser.ts [variant]
import { readFileSync, existsSync } from 'node:fs'

const variant = process.argv[2] ?? 'v061'
const browsers = ['chromium', 'webkit'] as const
const transports = ['leader', 'pgliteworker'] as const
type R = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

const load = (b: string, t: string): R | null => {
  const f = new URL(`../results/browser-${variant}-${b}-${t}.json`, import.meta.url)
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null
}
const MB = (n: number) => `${(n / 1e6).toFixed(2)} MB`
const ms = (n: number | undefined) => (n === undefined || n === null ? 'n/a' : `${Math.round(n)} ms`)
const lat = (l: R | undefined, k: string) => (l?.[k] ? `${l[k].p50} / ${l[k].p95}` : 'n/a')
const row = (cells: string[]) => `| ${cells.join(' | ')} |`

const L = Object.fromEntries(browsers.map((b) => [b, load(b, 'leader')]))
const P = Object.fromEntries(browsers.map((b) => [b, load(b, 'pgliteworker')]))
const head = row(['', ...browsers.map((b) => `${b} ${L[b]?.browser_version ?? ''}`)])
const sep = row(['---', ...browsers.map(() => '---')])
const line = (label: string, f: (b: string) => string) => row([label, ...browsers.map(f)])

const out: string[] = []
out.push(`### ${variant} (${L.chromium?.pglite ?? '?'})`, '', head, sep)
out.push(line('Cold load, bytes over the wire', (b) => MB(L[b]?.cold_warm?.cold_wire?.total_bytes)))
out.push(line('Accept-Encoding sent', (b) => `\`${L[b]?.cold_warm?.cold_wire?.accept_encoding}\``))
out.push(line('Cold load to first rpc(), localhost (median of 3)', (b) => ms(L[b]?.cold_warm?.cold_ready_ms_median)))
out.push(line('Cold load to first rpc(), 20 Mbit/s', (b) => ms(L[b]?.throttled_20mbit?.ready_ms)))
out.push(line('Warm reload (IndexedDB + HTTP cache)', (b) => ms(L[b]?.cold_warm?.warm_reload_ready_ms_median)))
out.push(line('Warm relaunch (new browser process, same profile)', (b) => ms(L[b]?.cold_warm?.warm_relaunch_ready_ms_median)))
out.push(line('Bytes re-downloaded on relaunch', (b) => MB(L[b]?.cold_warm?.warm_relaunch_wire?.total_bytes)))
out.push(line('Boot: snapshot .tar (brotli by the CDN)', (b) => ms(L[b]?.cold_warm?.cold_ready_ms_median)))
out.push(line('Boot: snapshot .tar.gz (gunzip in PGlite)', (b) => ms(L[b]?.boot_variants?.snapshot_tgz_ready_ms_median)))
out.push(line('Boot: initdb + ~53 KB migrations + seed', (b) => ms(L[b]?.boot_variants?.migrate_ready_ms_median)))
out.push(line('Boot: snapshot into memory only (no IndexedDB)', (b) => ms(L[b]?.boot_variants?.memory_only_ready_ms_median)))
const cw = (b: string) => L[b]?.cold_warm?.runs?.[0]?.cold?.worker?.steps_ms ?? {}
out.push(line('Worker: compile wasm + unpack fs bundle', (b) => ms(cw(b).engine_assets)))
out.push(line('Worker: fetch snapshot', (b) => ms(cw(b).snapshot_fetched)))
out.push(line('Worker: PGlite.create(loadDataDir)', (b) => ms(cw(b).pglite_created)))
for (const k of ['sell_unit', 'receive_unit', 'list_units', 'my_shops']) {
  out.push(line(`Latency p50 / p95 ms, \`${k}\` (leader tab)`, (b) => lat(L[b]?.cold_warm?.latency_idb, k)))
}
out.push(line('Latency p50 / p95 ms, `sell_unit` (follower tab)', (b) => lat(L[b]?.multitab?.latency_follower, 'sell_unit')))
out.push(line('Latency p50 / p95 ms, `list_units` (follower tab)', (b) => lat(L[b]?.multitab?.latency_follower, 'list_units')))
out.push(line('Latency, `sell_unit`, rpc via transaction() instead', (b) => lat(L[b]?.latency_variants?.idb_strict_rpc_via_transaction, 'sell_unit')))
out.push(line('Latency, `list_units`, rpc via transaction() instead', (b) => lat(L[b]?.latency_variants?.idb_strict_rpc_via_transaction, 'list_units')))
out.push(line('Latency, `sell_unit`, relaxedDurability', (b) => lat(L[b]?.latency_variants?.idb_relaxed_durability, 'sell_unit')))
out.push(line('Latency, `sell_unit`, memory only', (b) => lat(L[b]?.boot_variants?.latency_memory_only, 'sell_unit')))
out.push(line('PGliteWorker latency, `sell_unit` (leader tab)', (b) => lat(P[b]?.cold_warm?.latency_idb, 'sell_unit')))
out.push(line('PGliteWorker latency, `list_units` (leader tab)', (b) => lat(P[b]?.cold_warm?.latency_idb, 'list_units')))
out.push(line('PGliteWorker latency, `sell_unit`, relaxedDurability', (b) => lat(P[b]?.latency_variants?.idb_relaxed_durability, 'sell_unit')))
out.push(line('PGliteWorker latency, `sell_unit`, memory only', (b) => lat(P[b]?.boot_variants?.latency_memory_only, 'sell_unit')))
out.push(line('Wasm heap of the leader', (b) => `${L[b]?.cold_warm?.memory?.wasm_heap_mb ?? 'n/a'} MB`))
out.push(line('Browser RSS, blank page -> after cold boot', (b) => {
  const m = L[b]?.cold_warm?.memory
  return m ? `${m.browser_rss_blank_page_mb} -> ${m.browser_rss_after_cold_boot_mb} MB (+${m.delta_mb})` : 'n/a'
}))
out.push(line('Follower tab: ready (no download, no boot)', (b) => ms(L[b]?.multitab?.election?.b_ready_ms_as_follower)))
const mt = (b: string) => L[b]?.multitab?.inflight_command
out.push(line('Leader tab closed: command in flight on a follower', (b) =>
  mt(b) ? `${mt(b).first_attempt?.ok ? 'completed' : 'failed'} ${ms(mt(b).settled_after_close_ms)} after close; invoices +${mt(b).invoices_after - mt(b).invoices_before}` : 'n/a'))
const two = (b: string) => L[b]?.multitab?.two_followers_through_failover
out.push(line('Leader closed, 2 followers with queued commands', (b) =>
  two(b) ? `both ok in ${ms(two(b).settled_after_close_ms)}; invoices +${two(b).invoices_after - two(b).invoices_before}; same key again: replayed=${two(b).d_again_from_e_same_key?.value?.replayed}` : 'n/a'))
const pmt = (b: string) => P[b]?.multitab
out.push(line('PGliteWorker: command in flight on leader close', (b) =>
  pmt(b)?.inflight_command ? `${pmt(b).inflight_command.first_attempt?.error?.key ?? 'ok'} after ${ms(pmt(b).inflight_command.settled_after_close_ms)}` : 'n/a'))
out.push(line('PGliteWorker: query() in flight on leader close', (b) =>
  pmt(b)?.inflight_query ? (pmt(b).inflight_query.raw_query?.hung ? 'never settles (hung)' : JSON.stringify(pmt(b).inflight_query.raw_query?.error ?? 'ok')) : 'n/a'))
// The tail of the transaction reports whether it still saw the head's
// transaction-local setting, and whether it ran in the same transaction.
const txOutcome = (r: R | undefined) => {
  if (!r) return 'n/a'
  if (r.state_when_leader_closed && r.state_when_leader_closed !== 'open') return 'not exercised (not open when the leader closed)'
  if (r.hung) return 'never settles (hung)'
  if (!r.ok) return `rejected after ${ms(r.ms)}: ${r.error?.key ?? r.error?.message}`
  const v = r.value ?? {}
  return v.same_xid === false || v.head_visible === false
    ? `resolves OK, but the tail ran outside the transaction (head_visible=${v.head_visible}, same_xid=${v.same_xid})`
    : `resolves OK (head_visible=${v.head_visible}, same_xid=${v.same_xid})`
}
out.push(line('PGliteWorker: transaction() open across leader close', (b) => txOutcome(pmt(b)?.open_transaction?.raw_pgliteworker_transaction)))
out.push(line('PGliteWorker: same, behind the onLeaderChange watchdog', (b) => txOutcome(pmt(b)?.open_transaction?.with_app_watchdog)))
const dur = (r: R | null, relaxed: boolean) => r?.durability?.find((d: R) => d.relaxed_durability === relaxed)
out.push(line('Sale lost when the tab closes right after it (strict)', (b) => {
  const d = dur(L[b], false)
  return d ? `${d.lost}/${d.tries}` : 'n/a'
}))
out.push(line('Sale lost when the tab closes right after it (relaxed)', (b) => {
  const d = dur(L[b], true)
  return d ? `${d.lost}/${d.tries}` : 'n/a'
}))
out.push(line('Load average during the run (start -> end)', (b) => {
  const m = L[b]?.machine
  return m ? `${m.load_average_at_start?.[0]} -> ${m.load_average_at_end?.[0]}` : 'n/a'
}))
out.push('')

// Static sizes
const sizes = (L.chromium ?? L.webkit)?.static_sizes as R[] | undefined
if (sizes) {
  out.push(`#### Build output (${variant})`, '', row(['Asset', 'Raw', 'gzip -9', 'brotli -11', 'Fetched when']), row(['---', '---:', '---:', '---:', '---']))
  const when = (f: string) =>
    [
      [/pglite-[^.]+\.wasm$/, 'first visit, then HTTP cache'],
      [/pglite\.data-.*\.gz$/, 'first visit, then HTTP cache (already gzip: served as is)'],
      [/snapshot-[^.]+\.tar$/, 'first visit (default snapshot)'],
      [/snapshot\.tar-.*\.gz$/, 'only with format=tgz'],
      [/initdb-.*\.wasm$/, 'only with mode=migrate'],
      [/migrations-.*\.js$/, 'only with mode=migrate'],
      [/pglite-[^.]+\.data$/, 'never (emitted because PGlite references it)'],
      [/leader\.worker-.*\.js$/, 'every load, leader transport'],
      [/db\.worker-.*\.js$/, 'every load, PGliteWorker transport'],
      [/(index|backend)-.*\.js$/, 'every load'],
    ].find(([re]) => (re as RegExp).test(f))?.[1] ?? 'never (other PGlite file systems)'
  for (const s of sizes.filter((x) => x.raw > 20_000).sort((a, b) => b.raw - a.raw)) {
    out.push(row([`\`${s.file.replace(/-[A-Za-z0-9_-]{8}\./, '-[hash].')}\``, MB(s.raw), MB(s.gzip), MB(s.brotli), String(when(s.file))]))
  }
  out.push('')
}
console.log(out.join('\n'))
for (const t of transports) for (const b of browsers) if (!load(b, t)) console.error(`missing results/browser-${variant}-${b}-${t}.json`)
