import { describe, expect, it } from 'vitest';
import { computeCrossovers } from './crossover';

const one = (link) => computeCrossovers({ crossoverLinks: [link] }).crossovers[0];

describe('computeCrossovers dates', () => {
  it("passes the record's creation time through, apart from its event date", () => {
    const c = one({ id: 'x1', event_date: '2026-01-05', created_date: '2026-12-01T10:00:00Z' });
    expect(c.created_date).toBe('2026-12-01T10:00:00Z');
    expect(c.date).toBe('2026-01-05');
  });

  it('never takes an event date for a creation time', () => {
    expect(one({ id: 'x1', date: '2026-01-05' }).created_date).toBeNull();
    expect(one({ id: 'x2', event_date: '2026-01-05' }).created_date).toBeNull();
  });
});
