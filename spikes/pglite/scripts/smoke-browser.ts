// Quick check that a built variant boots in Chromium and WebKit, with both
// transports; prints the boot result or the full error.
//   npx tsx scripts/smoke-browser.ts [variant]
import { chromium, webkit } from 'playwright'
import { serve } from './serve.ts'

const variant = process.argv[2] ?? 'v061'
const root = new URL(`../dist-web/${variant}`, import.meta.url).pathname
const s = await serve({ root })
const log: string[] = []
for (const type of [chromium, webkit]) {
  const browser = await type.launch()
  for (const transport of ['leader', 'pgliteworker']) {
    const page = await browser.newPage()
    page.on('console', (m) => log.push(`[${type.name()} ${transport}] ${m.type()}: ${m.text()}`))
    page.on('pageerror', (e) => log.push(`[${type.name()} ${transport}] pageerror: ${e.message}`))
    await page.goto(`${s.url}?run=smoke-${transport}&transport=${transport}&autoboot=0`)
    const r = await page.evaluate(async () => {
      try {
        return { ok: true, boot: await window.spike.boot(), worker: await window.spike.workerBoot() }
      } catch (e) {
        const err = e as { key?: string; detail?: unknown; message?: string }
        return { ok: false, key: err.key, detail: err.detail, message: err.message }
      }
    })
    console.log(type.name(), transport, JSON.stringify(r))
    await page.close()
  }
  await browser.close()
}
console.log(log.slice(0, 40).join('\n'))
await s.close()
