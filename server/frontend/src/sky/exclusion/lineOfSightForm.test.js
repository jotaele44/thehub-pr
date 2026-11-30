import { describe, expect, it } from 'vitest';
import { EMPTY_LINE_DRAFT, MAX_DISTANCE_KM, lineFromDraft } from './lineOfSightForm';

// The line-of-sight form, as data (FDX-032): what a person types, turned into the two places and the settings the engine
// takes, or into the first thing that is wrong and the field it is in. Nothing is guessed: both heights and what they
// are measured from decide the answer, so they are required.
const good = {
  ...EMPTY_LINE_DRAFT,
  fromLat: '18.4663', fromLon: '-66.1057', fromHeight: '10', fromBasis: 'AGL',
  toLat: '18.4663', toLon: '-65.95', toHeight: '25', toBasis: 'DATUM',
};

describe('lineFromDraft', () => {
  it('reads two places, their heights and what each is measured from, with the standard refraction and step', () => {
    const r = lineFromDraft(good);
    expect(r.ok).toBe(true);
    expect(r.from).toEqual({ lat: 18.4663, lon: -66.1057, height: 10, basis: 'AGL' });
    expect(r.to).toEqual({ lat: 18.4663, lon: -65.95, height: 25, basis: 'DATUM' });
    expect(r.refractionK).toBe(0.13);
    expect(r.stepMetres).toBe(50);
    expect(r.distanceKmApprox).toBeGreaterThan(16);
    expect(r.distanceKmApprox).toBeLessThan(17);
  });

  it.each([
    ['fromLat', ''], ['fromLon', ''], ['fromHeight', ''], ['fromBasis', ''],
    ['toLat', ''], ['toLon', ''], ['toHeight', ''], ['toBasis', ''],
  ])('will not run without %s: it names the field and does not fill it in', (field, value) => {
    const r = lineFromDraft({ ...good, [field]: value });
    expect(r.ok).toBe(false);
    expect(r.field).toBe(field);
    expect(r.message).toMatch(/required|choose|Say whether/i);
  });

  it('refuses text that is not a number, and places that are not on the Earth', () => {
    expect(lineFromDraft({ ...good, fromLat: 'north' })).toMatchObject({ ok: false, field: 'fromLat' });
    expect(lineFromDraft({ ...good, toLat: '91' })).toMatchObject({ ok: false, field: 'toLat' });
    expect(lineFromDraft({ ...good, fromLon: '-181' })).toMatchObject({ ok: false, field: 'fromLon' });
    expect(lineFromDraft({ ...good, toHeight: '1e999' })).toMatchObject({ ok: false, field: 'toHeight' });
  });

  it('will not read a height above the ground that is below the ground, and bounds a height above the datum', () => {
    expect(lineFromDraft({ ...good, fromHeight: '-1' })).toMatchObject({ ok: false, field: 'fromHeight' });
    expect(lineFromDraft({ ...good, toBasis: 'DATUM', toHeight: '-30' }).ok).toBe(true);
    expect(lineFromDraft({ ...good, toBasis: 'DATUM', toHeight: '-5000' })).toMatchObject({ ok: false, field: 'toHeight' });
    expect(lineFromDraft({ ...good, toBasis: 'DATUM', toHeight: '40000' })).toMatchObject({ ok: false, field: 'toHeight' });
  });

  it('keeps the refraction coefficient and the step inside what the engine accepts, so the engine never throws on a form', () => {
    expect(lineFromDraft({ ...good, refractionK: '0.5' })).toMatchObject({ ok: false, field: 'refractionK' });
    expect(lineFromDraft({ ...good, refractionK: '-0.6' })).toMatchObject({ ok: false, field: 'refractionK' });
    expect(lineFromDraft({ ...good, refractionK: '' })).toMatchObject({ ok: false, field: 'refractionK' });
    expect(lineFromDraft({ ...good, refractionK: '0' }).ok).toBe(true);
    expect(lineFromDraft({ ...good, stepMetres: '4' })).toMatchObject({ ok: false, field: 'stepMetres' });
    expect(lineFromDraft({ ...good, stepMetres: '5000' })).toMatchObject({ ok: false, field: 'stepMetres' });
    expect(lineFromDraft({ ...good, stepMetres: '25' }).stepMetres).toBe(25);
  });

  it('refuses two places that are the same point, or nearly, and two that are further apart than this reads terrain for', () => {
    expect(lineFromDraft({ ...good, toLat: good.fromLat, toLon: good.fromLon })).toMatchObject({ ok: false, field: 'toLat' });
    expect(lineFromDraft({ ...good, toLon: '-66.10565' })).toMatchObject({ ok: false, field: 'toLat' });
    const far = lineFromDraft({ ...good, toLon: '-64.0' });
    expect(far.ok).toBe(false);
    expect(far.field).toBe('toLon');
    expect(far.message).toMatch(new RegExp(`at most ${MAX_DISTANCE_KM} km`));
  });

  it('does not change the draft it was given', () => {
    const copy = JSON.stringify(good);
    lineFromDraft(good);
    expect(JSON.stringify(good)).toBe(copy);
    expect(Object.isFrozen(EMPTY_LINE_DRAFT)).toBe(true);
  });
});
