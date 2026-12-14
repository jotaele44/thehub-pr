import { describe, expect, it } from 'vitest';
import { missingFederationMessages } from '@pr-federation/react';
import { englishT, enumLabel, messages, navLabel } from '@/i18n';

// Every source file except the catalogues and tests, as text.
const sources = Object.entries(import.meta.glob('/src/**/*.{js,jsx}', { query: '?raw', import: 'default', eager: true }))
  .filter(([path]) => !path.includes('/i18n/messages/') && !/\.test\.jsx?$/.test(path))
  .map(([, text]) => text)
  .join('\n');

const keys = Object.keys(messages.en);

describe('Hub messages', () => {
  it('has every key in both languages', () => {
    expect(missingFederationMessages(messages)).toEqual({});
    expect(Object.keys(messages['es-PR']).sort()).toEqual([...keys].sort());
  });

  it('has no empty string and no value that is only whitespace', () => {
    for (const locale of Object.keys(messages)) {
      for (const [key, value] of Object.entries(messages[locale])) {
        expect(typeof value, `${locale} ${key}`).toBe('string');
        expect(value.trim(), `${locale} ${key}`).not.toBe('');
      }
    }
  });

  it('uses the same placeholders in both languages', () => {
    const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    for (const key of keys) {
      expect(placeholders(messages['es-PR'][key]), key).toEqual(placeholders(messages.en[key]));
    }
  });

  it('has no key the application never looks up', () => {
    // A `value.<stored value>` key is reached through enumLabel, by the stored
    // value; it is used when that value is written somewhere in the source.
    const literal = (text) => sources.includes(`'${text}'`) || sources.includes(`"${text}"`);
    const unused = keys.filter((key) => !literal(key.startsWith('value.') ? key.slice('value.'.length) : key));
    expect(unused).toEqual([]);
  });

  it('looks up no key that is missing from the catalogue', () => {
    const used = new Set([...sources.matchAll(/\b(?:t|navLabel)\(\s*['"]([\w.]+)['"]/g)].map((match) => match[1]));
    expect(used.size).toBeGreaterThan(40);
    expect([...used].filter((key) => !keys.includes(key))).toEqual([]);
  });

  it('shows a stored value in the language on screen and leaves unknown values as recorded', () => {
    const spanish = (key) => messages['es-PR'][key];
    expect(enumLabel(englishT, 'NotConnected')).toBe('NotConnected');
    expect(enumLabel(spanish, 'NotConnected')).toBe('Sin conectar');
    expect(enumLabel(spanish, 'Passed')).toBe('Aprobada');
    // Ids, tiers and a producer's own terms have no entry and are not touched.
    for (const value of ['T1', 'prog-001', 'ControlPlane', 'CANDIDATE', '', 0, false]) {
      expect(enumLabel(spanish, value)).toBe(String(value));
    }
    expect(enumLabel(spanish, null)).toBe('');
    expect(enumLabel(spanish, undefined)).toBe('');
    // Object.prototype members are not vocabulary.
    expect(enumLabel(spanish, 'toString')).toBe('toString');
    expect(enumLabel(spanish, 'constructor')).toBe('constructor');
  });

  it('keeps the English of every stored value identical to the stored value', () => {
    for (const key of keys.filter((k) => k.startsWith('value.'))) {
      expect(messages.en[key], key).toBe(key.slice('value.'.length));
    }
  });

  it('keeps proper names out of the Spanish translations of proper names', () => {
    expect(messages['es-PR']['nav.hub']).toBe('Hub');
    expect(messages['es-PR']['layout.tagline']).toContain('PRII');
  });

  it('resolves a navigation label with or without a language in hand', () => {
    const label = navLabel('nav.sources');
    expect(label()).toBe('Sources');
    expect(label({})).toBe('Sources');
    expect(label({ t: (key) => `es:${key}` })).toBe('es:nav.sources');
    expect(englishT('nav.sources')).toBe('Sources');
  });
});
