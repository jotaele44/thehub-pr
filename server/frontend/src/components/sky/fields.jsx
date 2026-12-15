import React from 'react';
import { field } from './format';

// The form pieces the Sky workspace's panels share (P6-C, P6-D): a labelled field with its hint and its error, the text
// input and the select that point at them, and monospace text. A field's error is announced where it is (role="alert")
// and the input is marked invalid and described by it.
export function Field({ id, label, hint, error, children }) {
  return (
    <div className="text-sm">
      <label htmlFor={id} className="block">{label}</label>
      {children}
      {hint ? <p id={`${id}-hint`} className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
      {error ? <p id={`${id}-error`} role="alert" className="mt-0.5 text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

export function Input({ id, error, hint, ...rest }) {
  const described = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined;
  return <input id={id} className={field} aria-invalid={error ? 'true' : undefined} aria-describedby={described} {...rest} />;
}

// Several lines of monospace text (a list of times, a list of declared gaps): described and marked invalid as an Input is.
export function Textarea({ id, error, hint, rows = 4, ...rest }) {
  const described = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined;
  return <textarea id={id} rows={rows} spellCheck={false} className={`${field} py-1 font-mono`} aria-invalid={error ? 'true' : undefined} aria-describedby={described} {...rest} />;
}

export function Select({ id, error, options, ...rest }) {
  return (
    <select id={id} className={field} aria-invalid={error ? 'true' : undefined} aria-describedby={error ? `${id}-error` : undefined} {...rest}>
      {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select>
  );
}

// Digests, file names and ids have no break points; let them wrap only where they would
// otherwise push the page sideways (a 64-hex digest at tablet width beside the sidebar).
export const Mono = ({ children, ...rest }) => <span className="font-mono wrap-anywhere" {...rest}>{children}</span>;
