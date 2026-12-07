import { createContext, useContext, useEffect, useEffectEvent } from 'react';
import type { ScanEvent } from '@/design';

/** What a screen can ask of the frame around it. */
export interface FrameControls {
  /** Opens search (⌘K), with a query when a scan brought one. */
  openSearch: (query?: string) => void;
  /** Opens «مسح»: the camera, and the number typed by hand. */
  openScan: () => void;
  /** Hands scans to a screen rather than to search, until the returned release is called. */
  claimScans: (onScan: (scan: ScanEvent) => void) => () => void;
}

export const FrameControlsContext = createContext<FrameControls | null>(null);

export function useFrameControls(): FrameControls {
  const controls = useContext(FrameControlsContext);
  if (!controls) throw new Error('PIXA: useFrameControls() needs the frame (src/app/frame) above it.');
  return controls;
}

/**
 * For a screen that takes scans itself (selling, receiving, a stocktake):
 * while it is mounted, a scanner anywhere on the page and «مسح» hand it what
 * they read, instead of opening search with it. The screen mounted last
 * wins. A <ScanInput> with focus hears its scanner itself, either way.
 */
export function useClaimScans(onScan: (scan: ScanEvent) => void, enabled = true): void {
  const { claimScans } = useFrameControls();
  const deliver = useEffectEvent((scan: ScanEvent) => onScan(scan));
  useEffect(() => (enabled ? claimScans((scan) => deliver(scan)) : undefined), [claimScans, enabled]);
}
