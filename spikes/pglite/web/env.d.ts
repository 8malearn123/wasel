/// <reference types="vite/client" />

declare const __SPIKE_VARIANT__: string

declare module '@generated/manifest.json' {
  const manifest: {
    hash: string
    dataDir: string
    pglite: string
    bytes: Record<string, { raw: number; gzip9: number; brotli11: number }>
    migrations: { count: number; bytes: number }
  }
  export default manifest
}

declare module '@generated/migrations.json' {
  const bundle: { migrations: { name: string; sql: string }[]; seed: string; tuning: string[] }
  export default bundle
}
