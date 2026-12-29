import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { FederationLocaleProvider } from '@pr-federation/react';
import { HUB_DEFAULT_LOCALE, HUB_REPO, messages } from '@/i18n';
import { useT } from '@/i18n/useT';
import { HubLocale } from '@/test/HubLocale';
import ErrorBoundary from '@/components/ErrorBoundary';
import appSource from '../App.jsx?raw';
import indexHtml from '../../index.html?raw';

// The language switch is shown to everyone, so every page a route opens has to
// take its words from the catalogue: a page that does not would stay English
// under lang="es-PR" (docs/FEDERATION_GUI_STANDARD.md §14 rule 3).

const pageSources = import.meta.glob('./*.jsx', { query: '?raw', import: 'default', eager: true });
const SAVED = `fd-locale:${HUB_REPO}`;

function Probe() {
  const { t, locale } = useT();
  return <p data-locale={locale}>{t('nav.sources')}</p>;
}

const open = () => render(
  <FederationLocaleProvider repo={HUB_REPO} defaultLocale={HUB_DEFAULT_LOCALE} messages={messages}>
    <Probe />
  </FederationLocaleProvider>,
);

afterEach(() => {
  cleanup();
  window.localStorage.removeItem(SAVED);
  document.documentElement.lang = 'en';
});

describe('every routed page is on the catalogue', () => {
  const routed = [...appSource.matchAll(/import\('@\/pages\/([A-Za-z]+)'\)/g)].map((match) => match[1]);

  it('finds the route table', () => {
    expect(routed.length).toBeGreaterThan(30);
    expect(routed).toContain('Sources');
    expect(routed).toContain('BuildObservatory');
  });

  it.each(routed)('%s reads its words with useT', (page) => {
    const source = pageSources[`./${page}.jsx`];
    expect(source, `src/pages/${page}.jsx`).toBeTypeOf('string');
    expect(source).toMatch(/\buseT\(\)/);
  });
});

describe('the language a visitor starts in', () => {
  it('is English when nothing is saved', () => {
    window.localStorage.removeItem(SAVED);
    open();
    expect(HUB_DEFAULT_LOCALE).toBe('en');
    expect(screen.getByText('Sources')).toHaveAttribute('data-locale', 'en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('is the saved choice when there is one', () => {
    window.localStorage.setItem(SAVED, 'es-PR');
    open();
    expect(screen.getByText('Fuentes')).toHaveAttribute('data-locale', 'es-PR');
    expect(document.documentElement.lang).toBe('es-PR');
  });

  it('is set the same way before the first paint', () => {
    expect(indexHtml).toContain(`localStorage.getItem('${SAVED}')`);
    expect(indexHtml).toContain(`? locale : '${HUB_DEFAULT_LOCALE}'`);
  });
});

describe('the screen shown when a page fails to draw', () => {
  const Broken = () => { throw new Error('boom in the page'); };

  it('is in the language on screen, with the error itself as written', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<HubLocale locale="es-PR"><ErrorBoundary><Broken /></ErrorBoundary></HubLocale>);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Algo falló al mostrar esta vista');
    expect(alert).toHaveTextContent('boom in the page');
    expect(screen.getByRole('button', { name: 'Intentar de nuevo' })).toBeInTheDocument();
    cleanup();
    render(<HubLocale><ErrorBoundary><Broken /></ErrorBoundary></HubLocale>);
    expect(screen.getByRole('alert')).toHaveTextContent('Something broke while rendering this view');
    quiet.mockRestore();
  });
});
