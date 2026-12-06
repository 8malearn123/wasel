// Transport 1: PGliteWorker. Every tab starts this worker; Web Locks elect a
// leader, and only the leader's worker runs init(). The other tabs proxy
// every protocol message through it (see backend.ts for the costs).
import type { PGlite } from '@electric-sql/pglite'
import { worker } from '@electric-sql/pglite/worker'
import { answerMemoryProbe, bootPglite, type BootMeta } from './boot.ts'

export type { BootMeta }

let db: PGlite | undefined

worker({
  async init(options) {
    const r = await bootPglite(options.meta as BootMeta)
    db = r.db
    postMessage({ type: 'spike-boot', persisted: r.persisted, timings: r.timings, variant: __SPIKE_VARIANT__ })
    return r.db
  },
})

answerMemoryProbe(() => db)
