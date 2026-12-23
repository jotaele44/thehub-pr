// P7-C (FDX-042): the registry of the stations the National Weather Service lists for Puerto Rico.
//
// It is a view of the one list the weather panel already reads (`loadStations`), so it asks for nothing more. A station is shown as the service lists it: its identifier, its
// name, the provider label the service gives it, its position, its elevation as listed and its time zone. What no source read says about a station (its instruments) is
// stated as not covered, never left blank. The filters are applied here, in the browser, and send nothing.
export const NO_PROVIDER = '__none__';
export const INSTRUMENT_TEXT = 'not covered by any source read';

// The stations whose identifier or name contains the text (any case, spaces round it taken off, as plain text and not as a pattern), of the provider chosen (the exact label
// the service gave, or none for the stations that have none), in the order of the list. The very same station objects are returned.
export function filterStations(stations, { text = '', provider = '' } = {}) {
  if (!Array.isArray(stations)) return [];
  const needle = typeof text === 'string' ? text.trim().toLowerCase() : '';
  const wanted = typeof provider === 'string' ? provider : '';
  return stations.filter((s) => {
    if (wanted !== '' && (s.provider ?? NO_PROVIDER) !== wanted) return false;
    if (needle === '') return true;
    return s.id.toLowerCase().includes(needle) || (typeof s.name === 'string' && s.name.toLowerCase().includes(needle));
  });
}

// The choices for the provider filter with how many stations of the list each holds: every provider first, then the providers by label, then the stations that have none.
export function providerOptions(stations) {
  const list = Array.isArray(stations) ? stations : [];
  const counts = new Map();
  let none = 0;
  for (const s of list) {
    if (s.provider === null || s.provider === undefined) none += 1;
    else counts.set(s.provider, (counts.get(s.provider) ?? 0) + 1);
  }
  const options = [{ value: '', label: 'Every provider', count: list.length }];
  for (const [label, count] of [...counts.entries()].sort(([a], [b]) => a.localeCompare(b))) options.push({ value: label, label, count });
  if (none > 0) options.push({ value: NO_PROVIDER, label: 'No provider given', count: none });
  return options;
}
