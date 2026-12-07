import { describe, expect, it } from 'vitest';
import { blobOf, demoDatabaseOf, filesDatabaseName, keptFile } from './files';

describe('the demo’s files', () => {
  it('are kept as their bytes and type, which every browser’s IndexedDB takes, and come back as files', async () => {
    const kept = await keptFile(new Blob(['abc'], { type: 'image/png' }));
    expect(kept.type).toBe('image/png');
    expect(kept.bytes).toBeInstanceOf(ArrayBuffer);
    const back = blobOf(kept);
    expect(back?.type).toBe('image/png');
    expect(await back?.text()).toBe('abc');
    // Whatever else a path holds is no file.
    expect(blobOf(undefined)).toBeNull();
    expect(blobOf({ type: 'image/png' })).toBeNull();
  });

  it('live beside their database, by its name', () => {
    expect(filesDatabaseName('pixa2-demo-0123456789ab')).toBe('pixa2-demo-0123456789ab:files');
  });

  it('belong to their database when another build cleans up, as the database does', () => {
    expect(demoDatabaseOf('/pglite/pixa2-demo-0123456789ab')).toBe('pixa2-demo-0123456789ab');
    expect(demoDatabaseOf('pixa2-demo-0123456789ab:files')).toBe('pixa2-demo-0123456789ab');
    // Nothing else is the demo's to delete.
    expect(demoDatabaseOf('/pglite/other')).toBeNull();
    expect(demoDatabaseOf('pixa2-demo-0123456789ab')).toBeNull();
    expect(demoDatabaseOf('workbox-expiration')).toBeNull();
  });
});
