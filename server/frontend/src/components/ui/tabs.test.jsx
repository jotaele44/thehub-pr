import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Tabs, TabsList, TabsTrigger, TabsContent, edgeFadeMask, overflowSides, revealInList } from './tabs';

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

function stubRect(el, left, right) {
  el.getBoundingClientRect = () => ({ left, right, top: 0, bottom: 30, width: right - left, height: 30, x: left, y: 0 });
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

  it('scrolls the bar, not the page, to a focused tab', () => {
    render(<Bar />);
    const list = screen.getByRole('tablist');
    const tab = screen.getByRole('tab', { name: 'All Crossovers' });
    stubScroll(list, { scrollWidth: 600, clientWidth: 300, scrollLeft: 0 });
    stubRect(list, 0, 300);
    stubRect(tab, 320, 400);
    const pageScroll = vi.fn();
    tab.scrollIntoView = pageScroll;
    act(() => { tab.focus(); });
    // 400 - (300 - 24): the tab ends clear of the 24 px fade.
    expect(list.scrollLeft).toBe(124);
    expect(pageScroll).not.toHaveBeenCalled();
  });

  it('keeps the focused tab in view inside the bar when a tab changes size after focus', async () => {
    render(<Bar />);
    const list = screen.getByRole('tablist');
    const tab = screen.getByRole('tab', { name: 'All Crossovers' });
    stubScroll(list, { scrollWidth: 600, clientWidth: 300, scrollLeft: 0 });
    stubRect(list, 0, 300);
    stubRect(tab, 100, 200);
    act(() => { tab.focus(); });
    expect(list.scrollLeft).toBe(0);
    const pageScroll = vi.fn();
    tab.scrollIntoView = pageScroll;
    // A label that changes after focus (WebKit restyles the selected tab late;
    // counts load late) is a layout change the bar must follow, without
    // scrolling the page back to the bar.
    stubRect(tab, 100, 290);
    await act(async () => { tab.textContent = 'All Crossovers (12)'; await Promise.resolve(); });
    expect(list.scrollLeft).toBe(14);
    expect(pageScroll).not.toHaveBeenCalled();
  });

  it('does not scroll the page when the window resizes with a tab focused', () => {
    render(<Bar />);
    const tab = screen.getByRole('tab', { name: 'Matrix' });
    act(() => { tab.focus(); });
    const pageScroll = vi.fn();
    tab.scrollIntoView = pageScroll;
    act(() => { window.dispatchEvent(new Event('resize')); });
    expect(pageScroll).not.toHaveBeenCalled();
  });

  it('does not pull the bar back to the focused tab when a person scrolls it', () => {
    render(<Bar />);
    const list = screen.getByRole('tablist');
    const tab = screen.getByRole('tab', { name: 'Matrix' });
    act(() => { tab.focus(); });
    stubScroll(list, { scrollWidth: 600, clientWidth: 300, scrollLeft: 200 });
    stubRect(list, 0, 300);
    stubRect(tab, -196, -120);
    act(() => { fireEvent.scroll(list); });
    expect(list.scrollLeft).toBe(200);
  });

  function scrolledBar() {
    render(<Bar />);
    const list = screen.getByRole('tablist');
    const tab = screen.getByRole('tab', { name: 'Matrix' });
    stubScroll(list, { scrollWidth: 600, clientWidth: 300, scrollLeft: 0 });
    stubRect(list, 0, 300);
    stubRect(tab, 30, 100);
    act(() => { tab.focus(); });
    expect(list.scrollLeft).toBe(0);
    // The person moves the bar to its end: the focused tab is now off the left.
    list.scrollLeft = 300;
    stubRect(tab, -270, -200);
    return { list, tab };
  }

  it('does not pull a scrolled bar back to the focused tab when the window resizes', () => {
    const { list } = scrolledBar();
    act(() => { fireEvent.scroll(list); });
    act(() => { window.dispatchEvent(new Event('resize')); });
    expect(list.scrollLeft).toBe(300);
  });

  it('does not pull a scrolled bar back to the focused tab when a tab label changes', async () => {
    const { list } = scrolledBar();
    act(() => { fireEvent.scroll(list); });
    const other = screen.getByRole('tab', { name: 'Pairwise Panels' });
    await act(async () => { other.textContent = 'Pairwise Panels (3)'; await Promise.resolve(); });
    expect(list.scrollLeft).toBe(300);
  });

  it('stops following the focused tab on a wheel, swipe or scrollbar press, before any scroll event', () => {
    for (const gesture of [
      (list) => fireEvent.wheel(list, { deltaX: 40 }),
      (list) => fireEvent.touchStart(list),
      (list) => fireEvent.pointerDown(list),
    ]) {
      const { list } = scrolledBar();
      act(() => { gesture(list); });
      act(() => { window.dispatchEvent(new Event('resize')); });
      expect(list.scrollLeft).toBe(300);
      document.body.innerHTML = '';
    }
  });

  it('still keeps the focused tab in view on resize when the bar was not scrolled another way', () => {
    const { list } = scrolledBar();
    // No scroll event and no gesture: the bar moved by layout, not by a person.
    act(() => { window.dispatchEvent(new Event('resize')); });
    // 300 - (24 - -270): scrolled back so the tab starts clear of the fade.
    expect(list.scrollLeft).toBe(6);
  });

  it('follows the focused tab again after the next focus', () => {
    const { list, tab } = scrolledBar();
    act(() => { fireEvent.scroll(list); });
    const last = screen.getByRole('tab', { name: 'All Crossovers' });
    stubRect(last, 320, 400);
    act(() => { last.focus(); });
    expect(list.scrollLeft).toBe(424);
    // Revealed at 196-276; its label then grows by 50 px.
    stubRect(last, 196, 326);
    act(() => { window.dispatchEvent(new Event('resize')); });
    expect(list.scrollLeft).toBe(474);
    expect(tab).toBeTruthy();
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

  it('reveals a tab hidden on the left, clear of the fade', () => {
    const list = { scrollLeft: 200, getBoundingClientRect: () => ({ left: 0, right: 300 }) };
    revealInList(list, { getBoundingClientRect: () => ({ left: -50, right: 30 }) });
    expect(list.scrollLeft).toBe(126);
    revealInList(list, { getBoundingClientRect: () => ({ left: 40, right: 120 }) });
    expect(list.scrollLeft).toBe(126);
  });
});
