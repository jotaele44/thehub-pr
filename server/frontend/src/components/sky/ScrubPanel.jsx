import React, { useEffect, useRef, useState } from 'react';
import { clockText, describeInstant, valueText } from '@/sky/exclusion/scrub';
import { button } from './format';

// Moving through the observation window (P6-D, FDX-040): the sky of the result's chart at any instant of the window, not only
// the reported one. A VIEW, not a result: it changes what the chart shows and nothing else. The receipt, the candidates and the
// conclusion cover the whole window and are the same wherever this is. The slider is a native range input, so it is a slider
// to every assistive technology and answers the arrow, Home, End and Page keys without any code of ours.
export const PLAY_TICK_MS = 250;
export const PLAY_TICKS = 80; // the whole window plays in about 20 seconds, however many positions it has
export const ANNOUNCE_EVERY_MS = 500;

// A text that changes at most once in `every` ms, the last change always arriving: what a screen reader is told while a slider is dragged.
export function useThrottledText(text, every = ANNOUNCE_EVERY_MS) {
  const [shown, setShown] = useState(text);
  const last = useRef(0);
  useEffect(() => {
    const wait = last.current + every - Date.now();
    if (wait <= 0) {
      last.current = Date.now();
      setShown(text);
      return undefined;
    }
    const timer = setTimeout(() => { last.current = Date.now(); setShown(text); }, wait);
    return () => clearTimeout(timer);
  }, [text, every]);
  return shown;
}

function useReducedMotion() {
  const query = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const [reduced, setReduced] = useState(Boolean(query?.matches));
  useEffect(() => {
    if (!query) return undefined;
    const onChange = (event) => setReduced(event.matches);
    query.addEventListener?.('change', onChange);
    return () => query.removeEventListener?.('change', onChange);
  }, [query]);
  return reduced;
}

export const readoutText = (reconstruction, observation) => {
  const d = describeInstant(reconstruction);
  const when = valueText(Date.parse(reconstruction.time), observation);
  const inside = d.inside.length
    ? `Inside the sight line now: ${d.inside.map((o) => `${o.name} (${o.state})`).join(', ')}.`
    : 'Nothing that was checked is inside the sight line at this instant.';
  const missing = d.unavailable.length ? ` No place at this instant, so not drawn: ${d.unavailable.map((u) => `${u.name} (${u.reason})`).join(', ')}.` : '';
  return { when, sentence: `${inside}${missing}` };
};

// `playing` is held by the result, which also owns the position, so that every control that sets the position can stop Play.
export default function ScrubPanel({
  scrubber, observation, reconstruction, index, onIndex, playing, onPlaying,
}) {
  const reduced = useReducedMotion();
  const last = scrubber.instants.length - 1;
  const indexRef = useRef(index);
  indexRef.current = index;
  const { when, sentence } = readoutText(reconstruction, observation);
  const announced = useThrottledText(`${when}. ${sentence}`);

  useEffect(() => {
    if (!playing) return undefined;
    const perTick = Math.max(1, Math.ceil(last / PLAY_TICKS));
    const timer = setInterval(() => {
      // the ref is moved here as well as on render: ticks that run back to back (a throttled background tab) each go one step further
      const next = Math.min(last, indexRef.current + perTick);
      indexRef.current = next;
      onIndex(next);
      if (next >= last) onPlaying(false);
    }, PLAY_TICK_MS);
    return () => clearInterval(timer);
  }, [playing, last, onIndex, onPlaying]);

  const moveTo = (next) => { onPlaying(false); onIndex(Math.max(0, Math.min(last, next))); };
  const play = () => { if (index >= last) onIndex(0); onPlaying(true); };

  return (
    <section data-exclusion-scrub className="space-y-2" aria-labelledby="exclusion-scrub-heading">
      <h5 id="exclusion-scrub-heading" className="text-sm font-semibold">Move through the window</h5>
      <p data-scrub-banner className="rounded-md border border-border bg-muted/40 p-2 text-xs">
        A view, not a result. The receipt, the candidates and the conclusion cover the whole window and do not change as you move this; only the chart below does.
      </p>
      {last === 0 ? (
        <p data-scrub-single className="text-xs text-muted-foreground">This report is of one instant (no uncertainty in the time and a sight line that did not move), so there is nothing to move through.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={button} onClick={() => moveTo(index - 1)} disabled={index <= 0}>Step earlier</button>
            <button type="button" className={button} onClick={() => moveTo(index + 1)} disabled={index >= last}>Step later</button>
            <button type="button" className={button} onClick={() => moveTo(scrubber.reportedIndex)} disabled={index === scrubber.reportedIndex}>Back to the reported time</button>
            {playing
              ? <button type="button" className={button} onClick={() => onPlaying(false)}>Pause</button>
              : <button type="button" className={button} onClick={play} disabled={reduced}>Play</button>}
          </div>
          {reduced ? <p data-scrub-reduced className="text-xs text-muted-foreground">Play is off because your device asks for less motion. Use the slider or the step buttons.</p> : null}
          <div className="text-sm">
            <label htmlFor="exclusion-scrub-slider" className="block">Time within the window</label>
            <input
              id="exclusion-scrub-slider" data-testid="scrub-slider" type="range" className="h-11 w-full" min={0} max={last} step={1} value={index}
              aria-valuetext={valueText(scrubber.instants[index], observation)} onChange={(event) => moveTo(Number(event.target.value))}
            />
            <div className="flex justify-between text-xs text-muted-foreground" aria-hidden="true">
              <span>{clockText(scrubber.instants[0])} UTC</span>
              <span>{clockText(scrubber.instants[last])} UTC</span>
            </div>
          </div>
          <p className="text-xs text-muted-foreground" data-scrub-steps>
            {last + 1} positions: every {scrubber.stepSeconds} s across the window, the reported time, and the closest approach of each candidate.
          </p>
        </>
      )}
      <p data-scrub-readout data-testid="scrub-readout" className="text-sm">
        <strong>{when}.</strong> {sentence}
      </p>
      <p role="status" aria-live="polite" aria-atomic="true" data-scrub-live className="sr-only">{announced}</p>
    </section>
  );
}
