import { describe, expect, it } from 'vitest';
import nws from './fixtures/nwsObservations.json';
import { loadStations } from './weather';
import {
  INSTRUMENT_TEXT, NO_PROVIDER, filterStations, providerOptions,
} from './stations';

// P7-C (FDX-042): the registry of the stations the Weather Service lists for Puerto Rico. It is a view of the one list the weather panel reads (nothing more is asked), so the tests
// are of what it does with that list: the counts by provider, and the filters. A filter is applied here, in the browser, and sends nothing.
const S = (id, name, provider, extra = {}) => ({ id, name, provider, subProvider: null, latitude: 18.4, longitude: -66.0, elevationM: 3, timeZone: 'America/Puerto_Rico', ...extra });
const LIST = [
  S('TJSJ', 'San Juan, Luis Munoz Marin International Airport', 'OTHER-MTR'),
  S('TJBQ', 'Aguadilla, Rafael Hernandez Airport', 'OTHER-MTR'),
  S('AP166', 'Cabo Rojo', 'APRSWXNET'),
  S('41053', 'Buoy 41053', null),
  S('X1', null, 'HADS'),
  S('X2', 'Station (north) 2.5', 'HADS'),
];

describe('the filters', () => {
  const ids = (stations) => stations.map((s) => s.id);

  it('shows every station, in the order of the list, when nothing is asked for, and does not change the list', () => {
    const copy = JSON.parse(JSON.stringify(LIST));
    expect(ids(filterStations(LIST))).toEqual(ids(LIST));
    expect(ids(filterStations(LIST, {}))).toEqual(ids(LIST));
    expect(ids(filterStations(LIST, { text: '', provider: '' }))).toEqual(ids(LIST));
    expect(LIST).toEqual(copy);
    // the very same objects, not copies
    expect(filterStations(LIST)[0]).toBe(LIST[0]);
  });

  it('finds a station by any part of its identifier or its name, whatever the case, with the spaces round the text taken off', () => {
    expect(ids(filterStations(LIST, { text: 'tjsj' }))).toEqual(['TJSJ']);
    expect(ids(filterStations(LIST, { text: 'TJ' }))).toEqual(['TJSJ', 'TJBQ']);
    expect(ids(filterStations(LIST, { text: 'san juan' }))).toEqual(['TJSJ']);
    expect(ids(filterStations(LIST, { text: '  airport  ' }))).toEqual(['TJSJ', 'TJBQ']);
    expect(ids(filterStations(LIST, { text: 'CABO' }))).toEqual(['AP166']);
    expect(ids(filterStations(LIST, { text: '4105' }))).toEqual(['41053']);
  });

  it('finds a station with no name by its identifier alone, and never by the word "null"', () => {
    expect(ids(filterStations(LIST, { text: 'x1' }))).toEqual(['X1']);
    expect(ids(filterStations(LIST, { text: 'null' }))).toEqual([]);
  });

  it('reads the text as plain text, not as a pattern: a dot, a bracket and a star match only themselves', () => {
    expect(ids(filterStations(LIST, { text: '.' }))).toEqual(['X2']);
    expect(ids(filterStations(LIST, { text: '(north)' }))).toEqual(['X2']);
    expect(ids(filterStations(LIST, { text: '*' }))).toEqual([]);
    expect(ids(filterStations(LIST, { text: '[' }))).toEqual([]);
  });

  it('takes a text that is not text as nothing asked', () => {
    for (const text of [null, undefined, 5, {}]) expect(ids(filterStations(LIST, { text }))).toEqual(ids(LIST));
  });

  it('finds the stations of one provider by its exact label, and the stations that have none by the choice made for them', () => {
    expect(ids(filterStations(LIST, { provider: 'OTHER-MTR' }))).toEqual(['TJSJ', 'TJBQ']);
    expect(ids(filterStations(LIST, { provider: 'HADS' }))).toEqual(['X1', 'X2']);
    expect(ids(filterStations(LIST, { provider: NO_PROVIDER }))).toEqual(['41053']);
    expect(ids(filterStations(LIST, { provider: 'other-mtr' }))).toEqual([]); // a label is exact
    expect(ids(filterStations(LIST, { provider: 'NOT-A-PROVIDER' }))).toEqual([]);
  });

  it('asks for both at once: a station has to satisfy the text and the provider', () => {
    expect(ids(filterStations(LIST, { text: 'airport', provider: 'OTHER-MTR' }))).toEqual(['TJSJ', 'TJBQ']);
    expect(ids(filterStations(LIST, { text: 'san', provider: 'OTHER-MTR' }))).toEqual(['TJSJ']);
    expect(ids(filterStations(LIST, { text: 'san', provider: 'HADS' }))).toEqual([]);
  });

  it('matches a provider by its whole label, not by a part of one that another provider has', () => {
    const near = [S('N1', 'North', 'NOS'), S('N2', 'South', 'NOS-NWLON'), S('N3', 'East', 'OTHER-NOS')];
    expect(filterStations(near, { provider: 'NOS' }).map((s) => s.id)).toEqual(['N1']);
    expect(filterStations(near, { provider: 'NOS-NWLON' }).map((s) => s.id)).toEqual(['N2']);
    expect(filterStations(near, { provider: 'nos' })).toEqual([]);
  });

  it('reads a provider that is missing altogether (not null) as none, in the filter and in the counts', () => {
    const odd = [{ id: 'U1', name: 'Odd', latitude: null, longitude: null, elevationM: null, timeZone: null }, S('K1', 'Known', 'HADS')];
    expect(filterStations(odd, { provider: NO_PROVIDER }).map((s) => s.id)).toEqual(['U1']);
    expect(providerOptions(odd).map((o) => o.value)).toEqual(['', 'HADS', NO_PROVIDER]);
    expect(providerOptions(odd).find((o) => o.value === NO_PROVIDER).count).toBe(1);
  });

  it('has nothing to filter when there is no list', () => {
    expect(filterStations(null, { text: 'x' })).toEqual([]);
    expect(filterStations(undefined)).toEqual([]);
  });
});

describe('the providers', () => {
  it('counts the stations of each provider, with every provider first, the stations without one last, and says what each is', () => {
    expect(providerOptions(LIST)).toEqual([
      { value: '', label: 'Every provider', count: 6 },
      { value: 'APRSWXNET', label: 'APRSWXNET', count: 1 },
      { value: 'HADS', label: 'HADS', count: 2 },
      { value: 'OTHER-MTR', label: 'OTHER-MTR', count: 2 },
      { value: NO_PROVIDER, label: 'No provider given', count: 1 },
    ]);
  });

  it('leaves out the stations-without-a-provider choice when every station has one, and gives only "every provider" for an empty list', () => {
    expect(providerOptions(LIST.filter((s) => s.provider)).map((o) => o.value)).toEqual(['', 'APRSWXNET', 'HADS', 'OTHER-MTR']);
    expect(providerOptions([])).toEqual([{ value: '', label: 'Every provider', count: 0 }]);
    expect(providerOptions(null)).toEqual([{ value: '', label: 'Every provider', count: 0 }]);
  });

  it('has counts that add up to the list, and a choice that finds exactly that many stations', () => {
    const options = providerOptions(LIST);
    expect(options.slice(1).reduce((n, o) => n + o.count, 0)).toBe(options[0].count);
    for (const o of options) expect(filterStations(LIST, { provider: o.value })).toHaveLength(o.count);
  });
});

describe('the real list of stations', () => {
  // The reference is the frozen raw answer counted directly, not the reader that parses it.
  const raw = nws.stations.features.map((f) => f.properties);
  const rawCounts = {};
  for (const p of raw) { const k = typeof p.provider === 'string' && p.provider.trim() ? p.provider.trim() : NO_PROVIDER; rawCounts[k] = (rawCounts[k] ?? 0) + 1; }

  it('counts the providers of the 157 real stations as the raw answer does', async () => {
    const list = await loadStations({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => nws.stations }) });
    expect(list.stations).toHaveLength(157);
    const options = providerOptions(list.stations);
    expect(options[0].count).toBe(157);
    for (const o of options.slice(1)) expect(o.count, o.label).toBe(rawCounts[o.value]);
    expect(Object.fromEntries(options.slice(1).map((o) => [o.value, o.count]))).toEqual(rawCounts);
  });

  it('has the providers the frozen answer holds: amateur radio, hydrological, no provider, fire weather, tide, airports and the rest', () => {
    // The frozen answer is the later of the two reads made a few minutes apart, in which the service changed two labels (NOS-NWLON was 6 and is 5, MARITIME was 1 and is 2).
    expect(rawCounts).toEqual({
      APRSWXNET: 58, HADS: 53, [NO_PROVIDER]: 21, RAWS: 10, 'NOS-NWLON': 5, 'OTHER-MTR': 4, MesoWest: 3, ASOS: 1, MARITIME: 2,
    });
  });

  it('finds San Juan airport by its name, by its identifier and among the airports, and the 21 stations with no provider by the choice made for them', async () => {
    const list = await loadStations({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => nws.stations }) });
    expect(filterStations(list.stations, { text: 'TJSJ' }).map((s) => s.id)).toEqual(['TJSJ']);
    expect(filterStations(list.stations, { text: 'luis munoz' }).map((s) => s.id)).toEqual(['TJSJ']);
    expect(filterStations(list.stations, { provider: 'OTHER-MTR' }).map((s) => s.id).sort()).toEqual(['TJBQ', 'TJIG', 'TJPS', 'TJSJ']);
    expect(filterStations(list.stations, { provider: NO_PROVIDER })).toHaveLength(21);
  });
});

describe('what no source says', () => {
  it('names the instrument as not covered by any source read, and never leaves it blank', () => {
    expect(INSTRUMENT_TEXT).toBe('not covered by any source read');
  });
});
