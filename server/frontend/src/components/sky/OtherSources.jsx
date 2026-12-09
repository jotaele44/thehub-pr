import React from 'react';
import {
  EMPTY_SOURCE_DRAFT, MAX_DRAFT_SOURCES, SOURCE_TYPES, TRACKS_SOURCE_NAME,
} from '@/sky/exclusion/alignmentForm';
import { Field, Input, Select, Textarea } from './fields';
import { button } from './format';

// "Other sources (optional)" (P6-D, FDX-038): the times a person reads off a camera, a witness account or a sensor, placed on
// the same UTC timeline as the reported observation. These are times typed or pasted in: no video, image or sensor file is
// read, nothing is stored or sent. A clock offset is declared with how it is known and is never inferred; a gap is declared
// with its reason and is never filled in. The field ids are ex-source-<n>-<field> so an error can be sent back to its field.
export const sourceFieldId = (index, key) => `ex-source-${index}-${key}`;

export default function OtherSources({ sources, onChange, error, tracksLoaded }) {
  const errorOf = (index, key) => (error?.field === `source.${index}.${key}` ? error.message : undefined);
  const update = (index, key) => (event) => onChange(sources.map((s, i) => (i === index ? { ...s, [key]: event.target.value } : s)));
  const remove = (index) => onChange(sources.filter((_, i) => i !== index));
  const add = () => onChange([...sources, EMPTY_SOURCE_DRAFT]);
  const full = sources.length >= MAX_DRAFT_SOURCES;
  return (
    <fieldset className="space-y-2 rounded-xl border border-border p-3" data-exclusion-sources>
      <legend className="px-1 text-sm font-semibold">Other sources (optional)</legend>
      <p className="text-xs text-muted-foreground">
        Put the times from a camera, a witness or a sensor on the same UTC timeline as the report, to see which of them cover the reported window and where
        there is nothing. You type or paste the times: no video, image or sensor file is read, and nothing is stored or sent. A source with no report in the window
        is missing data, not a quiet period. {tracksLoaded ? `The tracks file loaded above joins this timeline as “${TRACKS_SOURCE_NAME}” (its own clock offset is already applied).` : 'A tracks file loaded above would join this timeline.'}
      </p>
      {sources.map((source, index) => (
        <fieldset key={index} className="space-y-2 rounded-lg border border-border p-3" data-exclusion-source={index}>
          <legend className="px-1 text-sm font-semibold">Source {index + 1}{source.name.trim() ? `: ${source.name.trim()}` : ''}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <Field id={sourceFieldId(index, 'name')} label="Name" error={errorOf(index, 'name')} hint="For example “Roof camera” or “Neighbour”"><Input id={sourceFieldId(index, 'name')} value={source.name} onChange={update(index, 'name')} error={errorOf(index, 'name')} hint /></Field>
            <Field id={sourceFieldId(index, 'sensorType')} label="What it is" error={errorOf(index, 'sensorType')}><Select id={sourceFieldId(index, 'sensorType')} options={SOURCE_TYPES} value={source.sensorType} onChange={update(index, 'sensorType')} error={errorOf(index, 'sensorType')} /></Field>
            <Field id={sourceFieldId(index, 'clockOffset')} label="Clock offset (s to add to reach UTC)" error={errorOf(index, 'clockOffset')} hint="Optional. Blank means the times are UTC as written"><Input id={sourceFieldId(index, 'clockOffset')} inputMode="decimal" value={source.clockOffset} onChange={update(index, 'clockOffset')} error={errorOf(index, 'clockOffset')} hint /></Field>
            <Field id={sourceFieldId(index, 'clockOffsetBasis')} label="How the offset is known" error={errorOf(index, 'clockOffsetBasis')} hint="Required with an offset: for example “camera showed 12:00:00 when the phone clock showed 11:59:57”"><Input id={sourceFieldId(index, 'clockOffsetBasis')} value={source.clockOffsetBasis} onChange={update(index, 'clockOffsetBasis')} error={errorOf(index, 'clockOffsetBasis')} hint /></Field>
          </div>
          <Field id={sourceFieldId(index, 'times')} label="Times (UTC, one per line)" error={errorOf(index, 'times')} hint="With a zone, and optionally a label after a comma: 2026-11-04T12:00:03Z, frame 2. Lines starting with # are ignored"><Textarea id={sourceFieldId(index, 'times')} value={source.times} onChange={update(index, 'times')} error={errorOf(index, 'times')} hint /></Field>
          <Field id={sourceFieldId(index, 'gaps')} label="Declared gaps (optional, one per line)" error={errorOf(index, 'gaps')} hint="start, end, reason: why this source has nothing then, for example “recording paused”. A gap is declared, never worked out"><Textarea id={sourceFieldId(index, 'gaps')} rows={3} value={source.gaps} onChange={update(index, 'gaps')} error={errorOf(index, 'gaps')} hint /></Field>
          <button type="button" className={button} onClick={() => remove(index)} aria-label={`Remove source ${index + 1}${source.name.trim() ? `: ${source.name.trim()}` : ''}`}>Remove this source</button>
        </fieldset>
      ))}
      {error?.field === 'sources' ? <p id="ex-sources-error" role="alert" className="text-xs text-destructive">{error.message}</p> : null}
      <button id="ex-sources" type="button" className={button} onClick={add} disabled={full} aria-describedby={error?.field === 'sources' ? 'ex-sources-error' : undefined}>
        {sources.length ? 'Add another source' : 'Add a source'}
      </button>
      {full ? <p className="text-xs text-muted-foreground">At most {MAX_DRAFT_SOURCES} other sources are aligned together.</p> : null}
    </fieldset>
  );
}
