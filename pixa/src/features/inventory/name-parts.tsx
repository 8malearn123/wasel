import { Fragment } from 'react';
import { FACT_SEPARATOR } from './catalog';

/**
 * A name of parts joined by « · »: a device's label from list_units and
 * get_unit («iPhone 15 · 128GB · أسود», private.variant_label), an option's
 * name («256GB · أسود»). Each part in its own bidi isolate, the whole in the
 * page's direction: in Arabic the parts read from the right in their order,
 * the product first, and a cell too narrow loses the last part first.
 * `dir="auto"` would lay the whole label left to right from its first Latin
 * letter, and an Arabic reader would meet its color first.
 */
export function NameParts({ text }: { text: string }) {
  return (
    <>
      {text.split(FACT_SEPARATOR).map((part, index) => (
        <Fragment key={`${index}:${part}`}>
          {index > 0 ? FACT_SEPARATOR : null}
          <bdi>{part}</bdi>
        </Fragment>
      ))}
    </>
  );
}
