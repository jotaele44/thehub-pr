import React from 'react';

// The form pieces of the Environment workspace: a labelled field with its hint and its error, and the text input and the select that point at them.
// A field's error is announced where it is (role="alert") and the input is marked invalid and described by it. These are the Sky workspace's pieces written
// again here on purpose: the Sky workspace's own `fields` and `format` modules import the astronomy engine, and a tab that reads earthquakes must not
// download a sky model to draw a text box (the build put it in a 63 KB shared chunk when it did).
export const button = 'min-h-[44px] rounded-md border border-border px-3 text-sm font-medium hover:bg-muted disabled:opacity-50';
const control = 'min-h-[44px] w-full rounded-md border border-border bg-background px-2 text-sm';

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
  return <input id={id} className={control} aria-invalid={error ? 'true' : undefined} aria-describedby={described} {...rest} />;
}

export function Select({ id, error, options, ...rest }) {
  return (
    <select id={id} className={control} aria-invalid={error ? 'true' : undefined} aria-describedby={error ? `${id}-error` : undefined} {...rest}>
      {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select>
  );
}
