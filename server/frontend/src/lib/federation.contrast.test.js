// @vitest-environment node
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MODULES, domainAccent } from './federation';

// Category text (`text-fed-*-fg`) is read on the category's own 10% tint
// (`bg-fed-*/10`). This resolves the real Tailwind config, index.css and
// federation surfaces, and holds every category to WCAG AA in both themes.
const frontend = path.resolve(import.meta.dirname, '../..');
const read = (file) => readFileSync(path.resolve(frontend, file), 'utf8');

// tailwind.config.js is CommonJS inside an ES module package; Tailwind loads it
// through its own loader, so evaluate it with a require of its own here.
function loadTailwindConfig() {
  const file = path.join(frontend, 'tailwind.config.js');
  const module = { exports: {} };
  new Function('module', 'require', read(file))(module, createRequire(file));
  return module.exports;
}

const fed = loadTailwindConfig().theme.extend.colors.fed;
const css = read('src/index.css');
const { semantic } = JSON.parse(read('../../federation-design/tokens/federation.tokens.json'));

const themeBlock = { light: /:root\s*\{([^}]*)\}/, dark: /\.dark\s*\{([^}]*)\}/ };
const SURFACES = ['surface', 'background', 'surfaceSecondary'];
const TINT = 0.1;
const AA = 4.5;

const clamp = (value) => Math.min(1, Math.max(0, value));

function hexToRgb(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}

function hslToRgb(channels) {
  const [h, s, l] = channels.split(/\s+/).map(parseFloat);
  const [sat, light] = [s / 100, l / 100];
  return [0, 8, 4].map((n) => {
    const k = (n + h / 30) % 12;
    return light - sat * Math.min(light, 1 - light) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  });
}

// Tailwind 4's palette is written in oklch.
function oklchToRgb(value) {
  const match = value.match(/^oklch\(([\d.]+)% ([\d.]+) ([\d.]+)\)$/);
  if (!match) throw new Error(`Expected an oklch() palette colour, got ${value}`);
  const [lightness, chroma, hue] = match.slice(1).map(Number);
  const L = lightness / 100;
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(clamp).map((c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
}

function luminance(rgb) {
  const [r, g, b] = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(one, other) {
  const [lighter, darker] = [luminance(one), luminance(other)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

// Resolves `hsl(var(--name))` against one theme's block in index.css.
function textColour(fg, theme) {
  const name = fg.match(/^hsl\(var\((--[\w-]+)\)\)$/)?.[1];
  if (!name) throw new Error(`fg must be hsl(var(--…)) so it can differ per theme, got ${fg}`);
  const channels = css.match(themeBlock[theme])[1].match(new RegExp(`${name}:\\s*([^;]+);`))?.[1];
  if (!channels) throw new Error(`${name} is not defined for the ${theme} theme`);
  return hslToRgb(channels);
}

const cases = Object.keys(themeBlock).flatMap((theme) =>
  Object.keys(fed).flatMap((category) => SURFACES.map((surface) => ({ theme, category, surface }))));

describe('federation category text contrast', () => {
  it('formula matches the known black-on-white and #767676-on-white ratios', () => {
    expect(contrast([0, 0, 0], [1, 1, 1])).toBeCloseTo(21, 5);
    expect(contrast(hexToRgb('#767676'), [1, 1, 1])).toBeCloseTo(4.54, 2);
  });

  it('covers the category of every module', () => {
    for (const { domain } of MODULES) {
      const accent = domainAccent(domain);
      const category = accent.text.match(/^text-fed-(\w+)-fg$/)?.[1];
      expect(Object.keys(fed), domain).toContain(category);
      expect(accent.bg, domain).toBe(`bg-fed-${category}/${TINT * 100}`);
    }
  });

  it.each(cases)('$category on $surface, $theme', ({ theme, category, surface }) => {
    const under = hexToRgb(semantic[theme][surface]);
    const tint = oklchToRgb(fed[category].DEFAULT).map((c, i) => TINT * c + (1 - TINT) * under[i]);
    expect(contrast(textColour(fed[category].fg, theme), tint)).toBeGreaterThanOrEqual(AA);
  });
});
