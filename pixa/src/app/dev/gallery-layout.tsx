import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** One part of the gallery, with its h2. */
export function GallerySection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={id} className="scroll-mt-6 text-20 font-semibold">
          {title}
        </h2>
        {description ? <p className="max-w-prose text-15 text-ink-2">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** A white panel for a group (direction.md rule 6), as the board's blocks. */
export function Panel({ title, className, children }: { title?: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-4 rounded-18 bg-panel p-5', className)}>
      {title ? <h3 className="text-15 font-semibold">{title}</h3> : null}
      {children}
    </div>
  );
}

/** A small caption under a demo: which props or which state it shows. */
export function Caption({ children }: { children: ReactNode }) {
  return <p className="text-12 text-ink-2">{children}</p>;
}

/** Code-like text (a token or a prop), kept left to right inside Arabic. */
export function Code({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <code dir="ltr" className={cn('text-13 text-ink', className)}>
      {children}
    </code>
  );
}
