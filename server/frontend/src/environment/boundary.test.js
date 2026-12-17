import { describe, expect, it } from 'vitest';

// P7-A: the Environment tab is its own lazy chunk and must stay light. A static import of anything of the Sky workspace (whose form helpers import the astronomy
// engine), of the map engines or of the Digital Twin from the Environment's own files would put that code in a chunk this tab downloads: the build did exactly
// that once (a 63 KB shared chunk), by way of the Sky workspace's `format` module. This reads the sources, so the check does not depend on a build.
const raw = import.meta.glob(['./*.{js,jsx}', '../components/environment/*.{js,jsx}', '!./*.test.*', '!../components/environment/*.test.*'], { query: '?raw', import: 'default', eager: true });
const sources = Object.entries(raw).map(([path, text]) => ({ file: path.replace(/^(\.\/|\.\.\/)/, (m) => (m === './' ? 'environment/' : '')), text }));
const importsOf = (text) => [...text.matchAll(/(?:^|\n)\s*(?:import|export)\b[^;]*?\bfrom\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1] ?? m[2]);

describe('what the Environment workspace may import', () => {
  it('finds its own files, so the check below is not vacuous', () => {
    const names = sources.map((s) => s.file);
    expect(names).toEqual(expect.arrayContaining(['environment/seismic.js', 'environment/seismicView.js', 'components/environment/SeismicPanel.jsx', 'components/environment/fields.jsx']));
    expect(importsOf(sources.find((s) => s.file === 'components/environment/SeismicPanel.jsx').text)).toEqual(expect.arrayContaining(['react', '@/environment/seismic', './fields']));
  });

  it('imports nothing of the Sky workspace, the astronomy engine, the map engines or the Digital Twin', () => {
    const banned = /(^|[/@])sky(\/|$)|astronomy|satellite|cesium|maplibre|three|digitalTwin|DigitalTwin|\/gis\//i;
    const offending = sources.flatMap((s) => importsOf(s.text).filter((spec) => banned.test(spec)).map((spec) => `${s.file} imports ${spec}`));
    expect(offending).toEqual([]);
  });

  it('keeps every import either a package it already uses or a file of the Environment workspace itself', () => {
    const allowed = /^(react|@\/environment\/[A-Za-z]+|@\/environment\/fixtures\/.*|\.\/[A-Za-z]+(\.jsx?)?|\.\.\/environment\/[A-Za-z]+)$/;
    const stray = sources.flatMap((s) => importsOf(s.text).filter((spec) => !allowed.test(spec)).map((spec) => `${s.file} imports ${spec}`));
    expect(stray).toEqual([]);
  });
});
