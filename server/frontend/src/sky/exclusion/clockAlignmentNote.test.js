import { describe, expect, it } from 'vitest';
import { alignSources } from './clockAlignment';

// A source may carry a note about how its times were obtained (P6-D): it is kept in the result's notes under the source's name,
// and nothing else about the alignment changes.
const source = (extra = {}) => ({ sourceId: 'Tracks file', sensorType: 'aircraft_track', clockOffsetSeconds: 0, events: [{ time: '2026-11-04T12:00:00Z' }], ...extra });

describe('a source note', () => {
  it('is kept in the notes under the source\'s name', () => {
    const r = alignSources([source({ note: 'Times as they were aligned when the file was read.' })]);
    expect(r.notes).toContain('Source Tracks file: Times as they were aligned when the file was read.');
  });

  it('adds nothing when there is none or it is blank, and does not touch the timeline', () => {
    const plain = alignSources([source()]);
    const blank = alignSources([source({ note: '   ' })]);
    expect(blank.notes).toEqual(plain.notes);
    expect(blank.timestampsUtc).toEqual(plain.timestampsUtc);
    expect(plain.notes).toEqual([]);
  });

  it('is not read as anything but text', () => {
    const r = alignSources([source({ note: 42 })]);
    expect(r.notes).toEqual([]);
  });
});
