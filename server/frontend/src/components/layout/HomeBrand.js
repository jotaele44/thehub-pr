import { createElement } from 'react'
import { Link } from 'react-router-dom'

export default function HomeBrand({ appIcon, label, tagline }) {
  // No aria-label: the accessible name must contain the visible "TheHub" text.
  return createElement(Link, {
    to: '/', 'data-prii-home': '', title: label,
    className: 'flex min-h-11 min-w-0 items-center gap-2 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2',
  }, createElement('img', { src: appIcon, alt: '', className: 'h-8 w-8 shrink-0 rounded-md object-contain' }),
  createElement('div', { className: 'min-w-0 leading-tight' },
    createElement('p', { className: 'truncate text-sm font-semibold tracking-wide' }, 'TheHub'),
    createElement('p', { className: 'truncate text-[11px] uppercase tracking-wider text-muted-foreground' }, tagline),
  ))
}
