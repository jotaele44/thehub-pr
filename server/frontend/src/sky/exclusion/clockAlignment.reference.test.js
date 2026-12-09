import { describe, expect, it } from 'vitest';
import reference from './fixtures/skywatcherReplayReference.json';
import { alignSources } from './clockAlignment';

// FDX-038: the Hub's alignment engine held to Skywatcher's own implementation of skywatcher-multisensor-replay-v1
// (sensor_replay/core.py, build_replay_receipt), which was run on each of these scenarios and its answers frozen. What this
// shows: the two read times, form the union timeline, and accept or refuse declared gaps the same way. What it does not
// show: that the times a person types are right, or anything about clock offsets (Skywatcher has none: it normalises times
// from explicit zones, and the Hub's declared offsets are its own).
const hubAnswer = (sources) => {
  try {
    return { accepted: true, alignment: alignSources(sources) };
  } catch (error) {
    if (error instanceof RangeError) return { accepted: false, error: error.message };
    throw error;
  }
};
const cases = reference.cases;
const agree = cases.filter((c) => c.expectation === 'AGREE');

describe('the fixture', () => {
  it('names the Skywatcher commit and file it was made from, and counts what it holds', () => {
    const g = reference.generated_by;
    expect(g.skywatcher_repository).toBe('jotaele44/skywatcher-pr');
    expect(g.skywatcher_commit).toMatch(/^[0-9a-f]{40}$/);
    expect(g.skywatcher_core_py_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(g.protocol).toBe('skywatcher-multisensor-replay-v1');
    expect(reference.counts.cases).toBe(cases.length);
    expect(reference.counts.accepted_by_skywatcher + reference.counts.refused_by_skywatcher).toBe(cases.length);
    // enough of both kinds for the comparison to mean something
    expect(agree.length).toBeGreaterThanOrEqual(240);
    expect(reference.counts.accepted_by_skywatcher).toBeGreaterThanOrEqual(150);
    expect(reference.counts.refused_by_skywatcher).toBeGreaterThanOrEqual(30);
  });

  it('holds each kind of refusal Skywatcher makes, so the comparison covers them', () => {
    const messages = cases.filter((c) => !c.skywatcher.accepted).map((c) => c.skywatcher.error);
    for (const needle of ['explicit UTC offset', 'overlapping gaps', 'must be before', 'invalid ISO-8601']) {
      expect(messages.filter((m) => m.includes(needle)).length, needle).toBeGreaterThan(0);
    }
  });
});

describe('the Hub\'s alignment engine against Skywatcher\'s replay', () => {
  it('accepts and refuses the same scenarios, one by one', () => {
    const differ = agree.filter((c) => hubAnswer(c.sources).accepted !== c.skywatcher.accepted).map((c) => c.name);
    expect(differ).toEqual([]);
  });

  it('gives the same union of timestamps where both accept: every instant once, in order, to within half a millisecond', () => {
    let compared = 0;
    for (const c of agree.filter((x) => x.skywatcher.accepted)) {
      const { alignment } = hubAnswer(c.sources);
      const hub = alignment.timestampsUtc.map((t) => Date.parse(t));
      const sky = c.skywatcher.timestamps_us;
      expect(hub.length, c.name).toBe(sky.length);
      expect(hub.length).toBe(alignment.counts.timestamps);
      hub.forEach((ms, i) => {
        expect(Math.abs(ms * 1000 - sky[i]), `${c.name} #${i}`).toBeLessThanOrEqual(500);
        // a time Skywatcher holds to the millisecond is the same millisecond in the Hub
        if (sky[i] % 1000 === 0) expect(ms * 1000, `${c.name} #${i}`).toBe(sky[i]);
      });
      compared += hub.length;
    }
    expect(compared).toBeGreaterThan(500);
  });

  it('gives the same declared gaps, in the same order, to the second', () => {
    let compared = 0;
    for (const c of agree.filter((x) => x.skywatcher.accepted)) {
      const { alignment } = hubAnswer(c.sources);
      const hub = alignment.gaps.map((g) => ({ sourceId: g.sourceId, startUs: Date.parse(g.startUtc) * 1000, endUs: Date.parse(g.endUtc) * 1000 }));
      expect(hub, c.name).toEqual(c.skywatcher.gaps);
      compared += hub.length;
    }
    expect(compared).toBeGreaterThan(50);
  });

  it('counts the same events and timestamps', () => {
    for (const c of agree.filter((x) => x.skywatcher.accepted)) {
      const { alignment } = hubAnswer(c.sources);
      expect(alignment.counts.events, c.name).toBe(c.skywatcher.observation_count);
      expect(alignment.counts.timestamps, c.name).toBe(c.skywatcher.timestamp_count);
    }
  });

  it('refuses where Skywatcher refuses, for the reason a person can act on', () => {
    const refused = agree.filter((c) => !c.skywatcher.accepted);
    expect(refused.length).toBeGreaterThanOrEqual(30);
    for (const c of refused) {
      const { error } = hubAnswer(c.sources);
      expect(error, c.name).toBeTruthy();
      if (c.skywatcher.error.includes('explicit UTC offset') || c.skywatcher.error.includes('invalid ISO-8601')) expect(error, c.name).toMatch(/time|UTC|ISO|date/i);
      if (c.skywatcher.error.includes('overlapping gaps')) expect(error, c.name).toMatch(/overlap/);
      if (c.skywatcher.error.includes('must be before')) expect(error, c.name).toMatch(/before it ends/);
    }
  });
});

describe('the differences that are on purpose', () => {
  it('refuses what Skywatcher accepts where the Hub asks for more: a gap with no reason, and a zone offset beyond 14 hours 59 minutes', () => {
    const stricter = cases.filter((c) => c.expectation === 'HUB_STRICTER');
    expect(stricter.map((c) => c.hub_error_pattern).sort()).toEqual(['UTC offset is not a real one', 'needs a reason']);
    for (const c of stricter) {
      expect(c.skywatcher.accepted, c.name).toBe(true);
      const hub = hubAnswer(c.sources);
      expect(hub.accepted, c.name).toBe(false);
      expect(hub.error, c.name).toMatch(new RegExp(c.hub_error_pattern));
    }
  });

  it('accepts the edges of the real range of zone offsets, -12:00 and +14:00, and -13:00 too, as Skywatcher does: its limit is 14 h 59 min either way', () => {
    for (const start of ['a zone at the edge', 'a zone offset of -13:00']) {
      const edge = cases.find((c) => c.name.startsWith(start));
      expect(edge, start).toBeDefined();
      expect(edge.skywatcher.accepted, start).toBe(true);
      expect(hubAnswer(edge.sources).accepted, start).toBe(true);
    }
  });

  it('keeps milliseconds where Skywatcher keeps microseconds, and says so', () => {
    const micro = cases.find((c) => c.name.startsWith('microseconds are kept'));
    const { alignment } = hubAnswer(micro.sources);
    expect(micro.skywatcher.timestamps_us[0] % 1000).toBe(456);
    expect(Date.parse(alignment.timestampsUtc[0]) * 1000).toBe(micro.skywatcher.timestamps_us[0] - 456);
    expect(alignment.limits.join(' ')).toMatch(/millisecond precision \(Skywatcher's replay keeps microseconds\)/);
  });

  it('adds a warning where an event is inside a gap its own source declared, which Skywatcher does not check', () => {
    const c = cases.find((x) => x.name.startsWith('an event inside a gap'));
    expect(c.skywatcher.accepted).toBe(true);
    const { alignment } = hubAnswer(c.sources);
    expect(alignment.warnings).toHaveLength(1);
    expect(alignment.warnings[0].message).toMatch(/one of the two is wrong/);
  });
});
