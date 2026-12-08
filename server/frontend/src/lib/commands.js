// Command palette model (FDX-055 / TWIN-095). Navigation commands are derived
// from NAV_GROUPS, the app's single source of navigation truth, so the palette
// can never list a destination the sidebar does not have (no duplicates, no dead
// commands). Query-driven commands only appear when the query parses: free text
// searches the Federation, "lat, lon [z]" jumps the map, "Collection/id" opens a
// provenance record and an "ent_…" id opens the entity composition. Every
// command is a navigation; the palette performs no writes.
import { NAV_GROUPS } from '@/lib/nav';
import { englishT } from '@/i18n';
import { evidenceHref } from '@/lib/evidenceState';
import { entityHref, mapViewHref, parseCoordinateQuery, searchHref } from '@/lib/deepLinks';

export const EVIDENCE_COLLECTIONS = ['Sources', 'Entities', 'Observations', 'Alerts', 'Relationships', 'Correlations'];
const EVIDENCE_REF = new RegExp(`^(${EVIDENCE_COLLECTIONS.join('|')})/(\\S+)$`);
const ENTITY_ID = /^ent_[A-Za-z0-9]+$/;
export const MAX_COMMANDS = 50;

export function fold(text) {
  return String(text || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

// A registry label is text, or a function of the label context (lib/nav.js).
const resolveLabel = (label, t) => (typeof label === 'function' ? label({ t }) : label);

// `t` is the translator for the language on screen; English when none is given.
export function navigationCommands(groups = NAV_GROUPS, t = englishT) {
  const seen = new Set();
  const commands = [];
  for (const group of groups) {
    for (const item of group.items) {
      if (seen.has(item.path)) continue;
      seen.add(item.path);
      commands.push({ id: `nav:${item.path}`, label: resolveLabel(item.label, t), group: resolveLabel(group.label, t), href: item.path, kind: 'navigate' });
    }
  }
  return commands;
}

export function queryCommands(query, t = englishT) {
  const text = String(query || '').trim();
  if (!text) return [];
  const commands = [{ id: 'search', label: t('commands.search', { query: text }), group: t('commands.group.search'), href: searchHref(text), kind: 'search' }];
  const coordinates = parseCoordinateQuery(text);
  if (coordinates) {
    const place = { lat: coordinates.lat, lon: coordinates.lon, zoom: coordinates.z };
    commands.push({
      id: 'coordinates', label: coordinates.z === null ? t('commands.map', place) : t('commands.map_zoom', place), group: t('commands.group.map'),
      href: mapViewHref(coordinates), kind: 'map',
    });
  }
  const evidence = text.match(EVIDENCE_REF);
  if (evidence) {
    commands.push({
      id: 'evidence', label: t('commands.evidence', { reference: `${evidence[1]}/${evidence[2]}` }), group: t('commands.group.records'),
      href: evidenceHref(evidence[1], evidence[2]), kind: 'evidence',
    });
  }
  if (ENTITY_ID.test(text)) {
    commands.push({ id: 'entity', label: t('commands.entity', { id: text }), group: t('commands.group.records'), href: entityHref(text), kind: 'entity' });
  }
  return commands;
}

// Every query word must appear (AND), accent- and case-insensitively.
export function filterCommands(commands, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return commands;
  return commands.filter((command) => {
    const haystack = fold(`${command.label} ${command.group}`);
    return words.every((word) => haystack.includes(word));
  });
}

export function buildCommands(query, groups = NAV_GROUPS, t = englishT) {
  return [...queryCommands(query, t), ...filterCommands(navigationCommands(groups, t), query)].slice(0, MAX_COMMANDS);
}
