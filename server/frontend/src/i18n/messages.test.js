import { describe, expect, it } from 'vitest';
import { missingFederationMessages } from '@pr-federation/react';
import { englishT, messages, navLabel } from '@/i18n';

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
    const unused = keys.filter((key) => !sources.includes(`'${key}'`) && !sources.includes(`"${key}"`));
    expect(unused).toEqual([]);
  });

  it('looks up no key that is missing from the catalogue', () => {
    const used = new Set([...sources.matchAll(/\b(?:t|navLabel)\(\s*['"]([\w.]+)['"]/g)].map((match) => match[1]));
    expect(used.size).toBeGreaterThan(40);
    expect([...used].filter((key) => !keys.includes(key))).toEqual([]);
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
