import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AppLayout from './AppLayout';
import { ThemeProvider } from '@/lib/theme';
import { HubLocale } from '@/test/HubLocale';

vi.mock('@/hooks/useNotifications', () => ({
  useNotifications: () => ({ count: 2, criticalCount: 1, items: [], markAllRead: () => {} }),
}));

function renderLayout(locale) {
  return render(
    <ThemeProvider>
      <HubLocale locale={locale}>
        <MemoryRouter initialEntries={['/sources']}>
          <Routes>
            <Route element={<AppLayout />}>
              <Route path="*" element={<h1>Page under test</h1>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </HubLocale>
    </ThemeProvider>,
  );
}

afterEach(() => {
  vi.unstubAllEnvs();
  document.documentElement.lang = 'en';
});

describe('AppLayout language', () => {
  it('is in English by default, with no language switch while pages are English only', () => {
    renderLayout();
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getAllByRole('navigation', { name: 'Primary' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Sources' })[0]).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('PRII federation control plane')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Notifications: 2 new' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Language' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Español' })).toBeNull();
  });

  it('draws the chrome in Spanish when the language is Spanish', () => {
    renderLayout('es-PR');
    expect(document.documentElement.lang).toBe('es-PR');
    expect(screen.getAllByRole('navigation', { name: 'Principal' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Fuentes' })[0]).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('Saltar al contenido principal')).toBeInTheDocument();
    expect(screen.getByText('Plano de control de la federación PRII')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Notificaciones: 2 nuevas' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cambiar a tema/ })).toBeInTheDocument();
    // Producers keep their names.
    expect(screen.getAllByRole('link', { name: 'MoneySweep-PR' }).length).toBeGreaterThan(0);
    // No English chrome is left behind, and no raw key shows through.
    expect(screen.queryByRole('link', { name: 'Sources' })).toBeNull();
    expect(document.body.textContent).not.toMatch(/\b(nav|layout|commands|notifications)\.[a-z_.]+\b/);
  });

  it('shows the switch only when it is turned on, and switching changes the chrome and lang', () => {
    vi.stubEnv('VITE_LOCALE_SWITCH', '1');
    renderLayout();
    const group = screen.getByRole('group', { name: 'Language' });
    const spanish = within(group).getByRole('button', { name: 'Español' });
    expect(within(group).getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(spanish);
    expect(document.documentElement.lang).toBe('es-PR');
    expect(screen.getByRole('group', { name: 'Idioma' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Español' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('link', { name: 'Fuentes' }).length).toBeGreaterThan(0);
    expect(window.localStorage.getItem('fd-locale:thehub-pr')).toBe('es-PR');
  });

  it('has no accessibility violations in either language', async () => {
    vi.stubEnv('VITE_LOCALE_SWITCH', '1');
    for (const locale of ['en', 'es-PR']) {
      const { container, unmount } = renderLayout(locale);
      // The shell renders the sidebar and the small-screen bar together and
      // its stylesheet shows one of them. jsdom applies no stylesheet, so both
      // "Primary" landmarks are present here and landmark-unique fires. The
      // fixture matrix runs axe on the shell in real browsers, where one is hidden.
      expect(await axe(container, { rules: { 'landmark-unique': { enabled: false } } })).toHaveNoViolations();
      unmount();
    }
  });
});
