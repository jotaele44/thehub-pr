// P7-A: the words and the geometry of the earthquake panel, as pure functions, so what the page says and draws can be checked without a browser.
export const utcText = (ms) => `${new Date(ms).toISOString().replace('T', ' ').slice(0, 19)} UTC`;

// How long between two instants, in the largest two units that matter: "3 h 12 min", "45 min", "2 days 4 h".
export function spanText(ms) {
  const minutes = Math.floor(ms / 60_000); // a span below zero is under a minute too
  if (minutes < 1) return 'less than a minute';
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days > 0) return `${days} ${days === 1 ? 'day' : 'days'}${hours ? ` ${hours} h` : ''}`;
  if (hours > 0) return `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
  return `${minutes} min`;
}

export const magnitudeText = (event) => (event.magnitude === null ? 'magnitude not given' : `M ${event.magnitude.toFixed(1)}${event.magnitudeType ? ` ${event.magnitudeType}` : ''}`);
export const depthText = (event) => (event.depthKm === null ? 'depth not given' : `${event.depthKm.toFixed(1)} km deep`);
export const floorText = (minMagnitude) => (minMagnitude === null ? 'every magnitude' : `magnitude ${minMagnitude} or more`);
export const placeText = (request) => `${request.latitude}, ${request.longitude}`;

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// The sentence that carries a count with everything that makes it mean something: what, how big, how near, how long.
export function headline(result) {
  const { request, counts } = result;
  return `${plural(counts.withFloor, 'earthquake', 'earthquakes')} of ${floorText(request.minMagnitude)} within ${request.radiusKm} km of ${placeText(request)} in the last ${plural(request.days, 'day', 'days')}`;
}

// What to say beside the headline when the list the service gave and its own count do not simply agree.
export function stateNote(result) {
  if (result.state === 'INCONSISTENT') {
    return `The service's list holds ${result.counts.listed} events but its own count is ${result.counts.withFloor} (the catalogue may have changed between the two requests). The count is the service's; the list and the chart are read from the list. Read again to settle it.`;
  }
  if (result.state === 'TRUNCATED') {
    return `The catalogue holds ${result.counts.withFloor} events for this question; the list and the chart cover only the newest ${result.counts.listed}. The count is the service's.`;
  }
  return null;
}

// The strongest event is read from the list, so it is the strongest of the whole answer only when the list is the whole answer (state OK). When the catalogue holds
// more than the list (TRUNCATED, newest first) or the list and the service's count disagree (INCONSISTENT), an older or missing event may be stronger: the card says it
// is the strongest of those retrieved, why, and never "None in this window" for a window that holds events.
export function strongestScope(result) {
  const { withFloor, listed } = result.counts;
  if (result.state === 'TRUNCATED') {
    return { heading: 'Strongest of those retrieved', note: `Only the newest ${listed} of the ${withFloor} events were retrieved; an older, stronger event may not be among them.`, none: 'None among those retrieved.' };
  }
  if (result.state === 'INCONSISTENT') {
    return { heading: 'Strongest of those retrieved', note: `The list holds ${listed} events but the service counts ${withFloor}, so a stronger event may be missing from it.`, none: 'None among those retrieved.' };
  }
  return { heading: 'Strongest', note: null, none: 'None in this window.' };
}

// A bar for each 24 hours, tallest to the top of the drawing; with no event at all every bar is flat on the baseline.
export function barGeometry(bins, { width = 280, height = 110, gap = 6 } = {}) {
  const max = Math.max(0, ...bins.map((b) => b.count));
  const barWidth = (width - gap * (bins.length - 1)) / bins.length;
  return {
    max, width, height,
    bars: bins.map((bin, i) => {
      const h = max === 0 ? 0 : (bin.count / max) * height;
      return { x: i * (barWidth + gap), y: height - h, width: barWidth, height: h, count: bin.count, from: bin.from, to: bin.to };
    }),
  };
}

export const trendLabel = (bins) => `Earthquakes in each 24 hours of the last ${plural(bins.length, 'day', 'days')}, oldest first: ${bins.map((b) => b.count).join(', ')}.`;
