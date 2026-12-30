import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HubLocale } from '@/test/HubLocale';
import { messages } from '@/i18n';
import ConfidenceTrendChart from './ConfidenceTrendChart';

// Only the entity request is replaced, so a stored link goes through the real
// useCrossover and computeCrossovers before the chart reads it.

const store = vi.hoisted(() => ({ rows: {}, none: [] }));
vi.mock('@/hooks/useEntityData', () => ({
  useEntityData: (name) => ({ rows: store.rows[name] || store.none, isLoading: false, isError: false }),
}));
// jsdom has no layout, so recharts would draw nothing: show the series instead.
vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal()),
  ResponsiveContainer: ({ children }) => <div>{children}</div>,
  AreaChart: ({ data }) => <output data-testid="trend">{JSON.stringify(data)}</output>,
}));

const EMPTY = messages.en['dashboard.trend.empty'];
const HOUR = 3600e3;
const ago = (ms) => new Date(Date.now() - ms).toISOString();

const dated = { id: 'x1', confidence_score: 90, confidence_band: 'High', created_date: ago(HOUR) };
// An event date is not a creation time, so it must not put a link on the trend.
const undated = { id: 'x2', confidence_score: 50, confidence_band: 'Medium', date: ago(HOUR), event_date: ago(HOUR) };

const show = (...links) => {
  store.rows = { CrossoverLinks: links };
  render(<HubLocale><ConfidenceTrendChart /></HubLocale>);
};
const lastDay = () => JSON.parse(screen.getByTestId('trend').textContent).at(-1);

describe('ConfidenceTrendChart', () => {
  it('draws the trend for a stored link that carries created_date', () => {
    show(dated);
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
    expect(lastDay()).toMatchObject({ High: 1, Medium: 0, Low: 0 });
  });

  it('stays empty for a link that only has an event date', () => {
    show(undated);
    expect(screen.getByText(EMPTY)).toBeInTheDocument();
    expect(screen.queryByTestId('trend')).not.toBeInTheDocument();
  });

  it('leaves the undated link out when both kinds are stored', () => {
    show(dated, undated);
    expect(lastDay()).toMatchObject({ High: 1, Medium: 0, Low: 0 });
  });
});
