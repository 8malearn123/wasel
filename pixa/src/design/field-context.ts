import { createContext, useContext } from 'react';

/** What a <Field> tells the control inside it, so the label, hint and error are wired up. */
export interface FieldControlProps {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
  required?: boolean;
}

export const FieldContext = createContext<FieldControlProps | null>(null);

/** The id and ARIA attributes for a control inside a <Field>, or null outside one. */
export function useFieldControl(): FieldControlProps | null {
  return useContext(FieldContext);
}
