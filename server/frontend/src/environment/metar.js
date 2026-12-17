// Phase 7, P7-B: the groups of a raw METAR the weather panel checks the service's parsed fields against. The raw report is the station's own record and the
// service's parsed fields are a reading of it that loses things (a gust, a cloud layer, a whole temperature); this decodes the groups that matter, by the
// standard coding, so the two can be compared and a field that is empty is not taken for a quiet sky. It reads only what it can name: any other group (visibility,
// present weather, remarks it does not know) is listed in `ignored`, never read as a value.
export const KT_TO_KMH = 1.852;
export const FT_TO_M = 0.3048;
export const INHG_TO_PA = 3386.389;

const refuse = (reason) => ({ ok: false, reason });
const signed = (sign, tenths) => (sign === '1' ? -1 : 1) * (Number(tenths) / 10);
const wholeDegrees = (text) => (text.startsWith('M') ? -1 : 1) * Number(text.replace('M', ''));

// The service's raw message often holds the whole report twice ("TJSJ 151656Z ... A3003 TJSJ 151656Z ... A3003 RMK ..."). The first copy is read, the copies are
// counted and said to agree or not; the remarks are the ones after RMK.
export function decodeMetar(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return refuse('There is no raw report.');
  const found = raw.trim().split(/\s+/);
  const at = found.findIndex((t, i) => /^[A-Z][A-Z0-9]{3}$/.test(t) && /^\d{6}Z$/.test(found[i + 1] ?? ''));
  if (at < 0) return refuse('The raw report has no station and time group.');
  const station = found[at];
  // A repeated report can be glued to the group before it ("A3000TJPS 151055Z"); a space is put back before the station so the copy is found.
  const tokens = raw.trim().replace(new RegExp(`(\\S)(?=${station}\\s+\\d{6}Z)`, 'g'), '$1 ').split(/\s+/);
  const start = tokens.indexOf(station);
  const timeToken = tokens[start + 1];
  const rmk = tokens.indexOf('RMK', start);
  const end = rmk < 0 ? tokens.length : rmk;
  const repeats = [];
  for (let i = start + 2; i < end; i += 1) if (tokens[i] === station && tokens[i + 1] === timeToken) repeats.push(i);
  const firstEnd = repeats.length ? repeats[0] : end;
  const body = tokens.slice(start + 2, firstEnd);
  const copies = repeats.length + 1;
  const firstCopy = tokens.slice(start, firstEnd).join(' ');
  const bounds = [start, ...repeats, end];
  const copiesAgree = bounds.slice(0, -1).every((from, k) => tokens.slice(from, bounds[k + 1]).join(' ') === firstCopy);
  const remarks = rmk < 0 ? [] : tokens.slice(rmk + 1);

  const report = {
    station, day: Number(timeToken.slice(0, 2)), hour: Number(timeToken.slice(2, 4)), minute: Number(timeToken.slice(4, 6)),
    automatic: false, corrected: false, nil: false,
    wind: null, clouds: [], skyClear: null,
    temperatureWholeC: null, dewpointWholeC: null, temperatureTenthsC: null, dewpointTenthsC: null,
    altimeterInHg: null, altimeterHpa: null, seaLevelHpa: null, seaLevelNotAvailable: false,
    copies, copiesAgree, ignored: [],
  };
  for (const token of body) {
    let m;
    if (token === 'AUTO') report.automatic = true;
    else if (token === 'COR') report.corrected = true;
    else if (token === 'NIL') report.nil = true;
    else if ((m = /^(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?KT$/.exec(token))) {
      report.wind = { directionDegrees: m[1] === 'VRB' ? null : Number(m[1]), variable: m[1] === 'VRB', speedKt: Number(m[2]), gustKt: m[3] === undefined ? null : Number(m[3]) };
    } else if ((m = /^(FEW|SCT|BKN|OVC)(\d{3})(CB|TCU)?$/.exec(token))) report.clouds.push({ amount: m[1], baseFt: Number(m[2]) * 100, type: m[3] ?? null });
    else if ((m = /^VV(\d{3})$/.exec(token))) report.clouds.push({ amount: 'VV', baseFt: Number(m[1]) * 100, type: null });
    else if (['CLR', 'SKC', 'NSC', 'NCD'].includes(token)) report.skyClear = token;
    else if ((m = /^(M?\d{2})\/(M?\d{2})?$/.exec(token))) {
      report.temperatureWholeC = wholeDegrees(m[1]);
      report.dewpointWholeC = m[2] === undefined ? null : wholeDegrees(m[2]);
    } else if ((m = /^A(\d{4})$/.exec(token))) report.altimeterInHg = Number(m[1]) / 100;
    else if ((m = /^Q(\d{4})$/.exec(token))) report.altimeterHpa = Number(m[1]);
    else report.ignored.push(token);
  }
  for (const token of remarks) {
    let m;
    if ((m = /^T([01])(\d{3})([01])(\d{3})$/.exec(token))) {
      report.temperatureTenthsC = signed(m[1], m[2]);
      report.dewpointTenthsC = signed(m[3], m[4]);
    } else if ((m = /^SLP(\d{3})$/.exec(token))) {
      const n = Number(m[1]);
      report.seaLevelHpa = (n >= 500 ? 900 : 1000) + n / 10;
    } else if (token === 'SLPNO') report.seaLevelNotAvailable = true;
  }
  return { ok: true, report: Object.freeze(report) };
}
