import { CameraOff } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Spinner } from '@/design';
import { useT } from '@/i18n';
import { createBarcodeReader } from './barcode-reader';

type CameraStatus = 'starting' | 'scanning' | 'denied' | 'unavailable' | 'failed';

/** Between two reads of the video: about eight a second, light on a phone's battery. */
const READ_EVERY_MS = 120;

const canAskForCamera = () => typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function';

/**
 * Why the camera did not start, from getUserMedia's error: not allowed, or
 * not there to use (none, busy, broken, or a browser that cannot). `failed`
 * is kept for the reader not loading, which a connection fixes.
 */
function cameraError(error: unknown): CameraStatus {
  const name = error instanceof DOMException ? error.name : '';
  return name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable';
}

function stop(stream: MediaStream | null) {
  for (const track of stream?.getTracks() ?? []) track.stop();
}

/**
 * The camera, reading barcodes (./barcode-reader.ts): the back camera,
 * inline (iOS plays video full screen otherwise), until the first code is
 * read. When the camera is not allowed or not there, or the reader cannot
 * load, it says so and how to go on; the number can always be typed under it.
 * Its own chunk, loaded when «مسح» opens.
 */
export function CameraReader({ onRead }: { onRead: (text: string) => void }) {
  const t = useT();
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<CameraStatus>(() => (canAskForCamera() ? 'starting' : 'unavailable'));
  const read = useEffectEvent((text: string) => onRead(text));

  useEffect(() => {
    if (!canAskForCamera()) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The reader loads while the camera starts.
    const reader = createBarcodeReader();
    reader.catch(() => undefined);

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      } catch (error) {
        if (!stopped) setStatus(cameraError(error));
        return;
      }
      const element = video.current;
      if (stopped || element === null) {
        stop(stream);
        return;
      }
      element.srcObject = stream;
      await element.play().catch(() => undefined);
      let barcodes;
      try {
        barcodes = await reader;
      } catch {
        if (!stopped) setStatus('failed');
        return;
      }
      if (stopped) return;
      setStatus('scanning');
      const tick = async () => {
        if (stopped) return;
        try {
          // HAVE_CURRENT_DATA: a frame to read.
          const text = element.readyState >= 2 ? await barcodes.read(element) : null;
          if (text !== null && text.trim() !== '' && !stopped) {
            stopped = true;
            read(text);
            return;
          }
        } catch {
          // A frame that could not be read: the next one may.
        }
        timer = setTimeout(() => void tick(), READ_EVERY_MS);
      };
      void tick();
    }

    void start();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stop(stream);
    };
  }, []);

  const problem =
    status === 'denied'
      ? { title: t('frame.scan.denied'), fix: t('frame.scan.deniedFix') }
      : status === 'unavailable'
        ? { title: t('frame.scan.unavailable'), fix: t('frame.scan.unavailableFix') }
        : status === 'failed'
          ? { title: t('frame.scan.failed'), fix: t('frame.scan.failedFix') }
          : null;

  if (problem !== null) {
    return (
      <div data-slot="camera-reader" data-status={status} role="alert" className="flex items-start gap-3 rounded-18 bg-surface p-4">
        <CameraOff aria-hidden className="size-6 shrink-0 text-ink-2" />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-15 font-semibold text-ink">{problem.title}</p>
          <p className="text-13 text-ink-2">{problem.fix}</p>
        </div>
      </div>
    );
  }

  return (
    <div data-slot="camera-reader" data-status={status} className="relative aspect-4/3 overflow-hidden rounded-18 bg-navy">
      <video ref={video} playsInline muted autoPlay aria-hidden className="size-full object-cover" />
      {/* Where to hold the code. */}
      <div aria-hidden className="absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-12 border-2 border-on-navy" />
      <p className="absolute inset-x-4 bottom-3 flex items-center justify-center gap-2 text-center text-13 text-on-navy">
        {status === 'starting' ? (
          <>
            <Spinner size="sm" decorative />
            {t('frame.scan.starting')}
          </>
        ) : (
          t('frame.scan.aim')
        )}
      </p>
    </div>
  );
}
