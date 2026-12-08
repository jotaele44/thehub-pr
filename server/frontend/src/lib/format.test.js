import { describe, expect, it } from 'vitest';
import { formatCurrency, formatDate, formatDateTime, formatNumber } from './format';

const UTC = { timeZone: 'UTC' };

describe('format', () => {
  it('writes a date in the language on screen', () => {
    const day = '2026-03-05T15:00:00Z';
    expect(formatDate(day, 'en', { dateStyle: 'long', ...UTC })).toBe('March 5, 2026');
    expect(formatDate(day, 'es-PR', { dateStyle: 'long', ...UTC })).toBe('5 de marzo de 2026');
    expect(formatDate(new Date(day), 'en', { dateStyle: 'long', ...UTC })).toBe('March 5, 2026');
  });

  it('writes a date and time', () => {
    const text = formatDateTime('2026-03-05T15:04:00Z', 'en', { dateStyle: 'medium', timeStyle: 'short', ...UTC });
    expect(text).toContain('Mar 5, 2026');
    expect(text).toMatch(/3:04/);
  });

  it('returns an empty string for a date that is missing or unreadable', () => {
    for (const value of [null, undefined, '', 'not a date', NaN, new Date('nope')]) {
      expect(formatDate(value, 'en')).toBe('');
      expect(formatDateTime(value, 'es-PR')).toBe('');
    }
  });

  it('treats 0 as a date and as a number, not as missing', () => {
    expect(formatDate(0, 'en', { dateStyle: 'long', ...UTC })).toBe('January 1, 1970');
    expect(formatNumber(0, 'en')).toBe('0');
    expect(formatCurrency(0, 'en')).toBe('$0.00');
  });

  it('writes numbers and money in the language on screen', () => {
    expect(formatNumber(1234567.5, 'en')).toBe('1,234,567.5');
    expect(formatNumber('1234567.5', 'en')).toBe('1,234,567.5');
    expect(formatNumber(-42, 'en')).toBe('-42');
    expect(formatCurrency(1250000, 'en')).toBe('$1,250,000.00');
    // Puerto Rico writes US dollars with the US separators.
    expect(formatCurrency(1250000, 'es-PR')).toBe('$1,250,000.00');
    expect(formatCurrency(1250000, 'en', 'USD', { maximumFractionDigits: 0 })).toBe('$1,250,000');
  });

  it('returns an empty string for a number that is missing or unreadable', () => {
    for (const value of [null, undefined, '', 'abc', NaN, Infinity, -Infinity, true, false]) {
      expect(formatNumber(value, 'en')).toBe('');
      expect(formatCurrency(value, 'es-PR')).toBe('');
    }
  });
});
