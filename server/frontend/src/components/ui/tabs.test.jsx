import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Tabs, TabsList, TabsTrigger, TabsContent, edgeFadeMask, overflowSides } from './tabs';

function Bar({ listProps = {} }) {
  return (
    <Tabs defaultValue="a">
      <TabsList aria-label="Views" {...listProps}>
        <TabsTrigger value="a">Matrix</TabsTrigger>
        <TabsTrigger value="b">Pairwise Panels</TabsTrigger>
        <TabsTrigger value="c">All Crossovers</TabsTrigger>
      </TabsList>
      <TabsContent value="a">A</TabsContent>
      <TabsContent value="b">B</TabsContent>
      <TabsContent value="c">C</TabsContent>
    </Tabs>
  );
}

function stubScroll(el, { scrollWidth, clientWidth, scrollLeft = 0 }) {
  Object.defineProperty(el, 'scrollWidth', { configurable: true, value: scrollWidth });
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: clientWidth });
  el.scrollLeft = scrollLeft;
}

describe('TabsList', () => {
  it('starts tabs at the left edge and never centres them', () => {
    render(<Bar />);
    const list = screen.getByRole('tablist');
    expect(list.className).toContain('justify-start');
    expect(list.className).not.toMatch(/justify-center|safe_center/);
    expect(list.className).toContain('min-h-9');
    expect(list.className).not.toMatch(/(^|\s)h-9(\s|$)/);
  });

  it("keeps the caller's layout classes", () => {
    render(<Bar listProps={{ className: 'mb-4 flex h-auto flex-wrap justify-start' }} />);
    const list = screen.getByRole('tablist');
    for (const cls of ['mb-4', 'flex', 'h-auto', 'flex-wrap', 'justify-start']) {
      expect(list.classList.contains(cls)).toBe(true);
    }
  });

  it('forwards its ref and a caller style', () => {
    const ref = React.createRef();
    render(<Bar listProps={{ ref, style: { marginTop: '3px' } }} />);
    expect(ref.current).toBe(screen.getByRole('tablist'));
    expect(ref.current.style.marginTop).toBe('3px');
  });

  // jsdom drops mask-image, so the fade itself is checked through edgeFadeMask
  // below and in real browsers.
  it('marks each edge that hides tabs, following the scroll', () => {
    render(<Bar />);
    const list = screen.getByRole('tablist');
    expect(list.hasAttribute('data-overflow-end')).toBe(false);

    stubScroll(list, { scrollWidth: 600, clientWidth: 300, scrollLeft: 0 });
    act(() => { fireEvent.scroll(list); });
    expect(list.hasAttribute('data-overflow-start')).toBe(false);
    expect(list.hasAttribute('data-overflow-end')).toBe(true);

    list.scrollLeft = 150;
    act(() => { fireEvent.scroll(list); });
    expect(list.hasAttribute('data-overflow-start')).toBe(true);
    expect(list.hasAttribute('data-overflow-end')).toBe(true);

    list.scrollLeft = 300;
    act(() => { fireEvent.scroll(list); });
    expect(list.hasAttribute('data-overflow-start')).toBe(true);
    expect(list.hasAttribute('data-overflow-end')).toBe(false);

    stubScroll(list, { scrollWidth: 300, clientWidth: 300, scrollLeft: 0 });
    act(() => { fireEvent.scroll(list); });
    expect(list.hasAttribute('data-overflow-start')).toBe(false);
    expect(list.hasAttribute('data-overflow-end')).toBe(false);
  });

  it('scrolls a focused tab into view', () => {
    render(<Bar />);
    const tab = screen.getByRole('tab', { name: 'All Crossovers' });
    const spy = vi.fn();
    tab.scrollIntoView = spy;
    act(() => { tab.focus(); });
    expect(spy).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
  });
  it('keeps the focused tab in view when a tab changes size after focus', async () => {
    render(<Bar />);
    const tab = screen.getByRole('tab', { name: 'All Crossovers' });
    act(() => { tab.focus(); });
    const spy = vi.fn();
    tab.scrollIntoView = spy;
    // A label that changes after focus (WebKit restyles the selected tab late;
    // counts load late) is a layout change the bar must follow.
    await act(async () => { tab.textContent = 'All Crossovers (12)'; await Promise.resolve(); });
    expect(spy).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
  });

  it('does not pull the bar back to the focused tab when a person scrolls it', () => {
    render(<Bar />);
    const list = screen.getByRole('tablist');
    const tab = screen.getByRole('tab', { name: 'Matrix' });
    act(() => { tab.focus(); });
    const spy = vi.fn();
    tab.scrollIntoView = spy;
    stubScroll(list, { scrollWidth: 600, clientWidth: 300, scrollLeft: 200 });
    act(() => { fireEvent.scroll(list); });
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('overflow helpers', () => {
  it('reports no overflow when content fits', () => {
    expect(overflowSides({ scrollWidth: 300, clientWidth: 300, scrollLeft: 0 })).toEqual({ start: false, end: false });
    expect(overflowSides(null)).toEqual({ start: false, end: false });
    expect(edgeFadeMask({ start: false, end: false })).toBeUndefined();
  });

  it('fades only the hidden edges', () => {
    expect(edgeFadeMask({ start: false, end: true })).toBe(
      'linear-gradient(to right, #000, #000, #000 calc(100% - 24px), transparent)');
    expect(edgeFadeMask({ start: true, end: false })).toBe(
      'linear-gradient(to right, transparent, #000 24px, #000, #000)');
  });
});
