// Foundations: the tokens as a reader meets them. Type roles, density,
// elevation, radius, focus and the chart sets, for review by eye in both
// themes and for the matrix (overflow at every width, axe in both themes).
// Every record here is invented. `?repo=` and `?theme=` as on the other pages.
import React from 'react'
import { createRoot } from 'react-dom/client'
import { FederationButton, FederationScrollRegion, FederationStatCard } from '@pr-federation/react'
import tokens from '../../tokens/federation.tokens.json'
import '../../styles/foundation.css'
import '../../styles/primitives.css'
import '../../styles/states.css'
import '../../styles/controls.css'
import '../../styles/shell.css'
import './foundations-styles.css'

const params = new URLSearchParams(window.location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
document.documentElement.dataset.theme = theme
document.documentElement.dataset.repo = params.get('repo') || 'thehub-pr'

const TYPE = [
  ['page-title', 'Page title', 'Contracts awarded in Ponce'],
  ['section-title', 'Section title', 'Awards by agency'],
  ['panel-title', 'Panel title', 'Reservoir levels this week'],
  ['body', 'Body', 'Three contracts share a vendor address. None has been reviewed.'],
  ['label', 'Label', 'Award date'],
  ['caption', 'Caption', 'Updated 4 minutes ago'],
  ['data', 'Data', 'ctr-2026-00418'],
  ['metric', 'Metric', '$1,284,500'],
]
const ROWS = [['ctr-418', '48,250', 'Reviewed', 'success'], ['ctr-419', '1,284,500', 'Flagged', 'danger'], ['ctr-420', '9,900', 'New', 'neutral']]
const DENSITY = [['comfortable', 'Comfortable'], ['compact', 'Compact'], ['dense', 'Dense']]
const LEVELS = [[1, 'lg', 'Panel', 'Level 1, large radius'], [2, 'xl', 'Menu or dialog', 'Level 2, extra-large radius'], [3, 'xl', 'Floating over a map', 'Level 3, extra-large radius']]
const SERIES = ['Contracts', 'Water and power', 'Airspace', 'Cases', 'Sources', 'Reports', 'Alerts', 'Failures']
const RAMPS = [['seq', 'Low', 'High', 'Sequential: how much'], ['div', 'Below', 'Above', 'Diverging: which side of a baseline']]

function Page() {
  return <main className="fd-app fnd">
    <h1 style={{ font: 'var(--fd-type-page-title)', letterSpacing: 'var(--fd-tracking-tight)' }}>Foundations {tokens.version}</h1>

    <section><h2>Type</h2>
      <dl className="fnd-type">{TYPE.map(([role, name, sample]) => <div key={role}><dt>{name}</dt><dd style={{ font: `var(--fd-type-${role})` }}>{sample}</dd></div>)}</dl>
    </section>

    <section><h2>Density</h2>
      <div className="fnd-grid">{DENSITY.map(([id, name]) => <div className="fd-panel" key={id} data-density={id}>
        <h3>{name}</h3>
        <FederationScrollRegion label={`${name} table`} axis="x">
          <table><thead><tr><th>Contract</th><th className="fnd-number">Amount ($)</th><th>Status</th></tr></thead>
            <tbody>{ROWS.map(([ref, amount, status, tone]) => <tr key={ref}><td className="fnd-code">{ref}</td><td className="fnd-number">{amount}</td><td><span className="fd-badge" data-tone={tone}>{status}</span></td></tr>)}</tbody></table>
        </FederationScrollRegion>
      </div>)}</div>
    </section>

    <section><h2>Elevation and radius</h2>
      <div className="fnd-grid fnd-levels">{LEVELS.map(([level, radius, name, note]) => <div key={level} className="fnd-level" style={{ boxShadow: `var(--fd-shadow-${level})`, borderRadius: `var(--fd-radius-${radius})` }}><h3>{name}</h3><p>{note}</p></div>)}</div>
    </section>

    <section><h2>Figures</h2>
      <div className="fnd-grid"><FederationStatCard label="Open cases" value="128" sub="12 opened this week" /><FederationStatCard label="Sources verified" value="1,047" sub="of 1,210" /><FederationStatCard label="Gates failing" value="3" tone="danger" sub="2 block the release" /></div>
    </section>

    <section><h2>Focus</h2>
      <div className="fnd-grid">{['page', 'tinted', 'map'].map((surface) => <div key={surface} className={`fnd-focus fnd-focus--${surface}`}>
        <FederationButton variant="secondary" className="fnd-ringed">On a {surface === 'page' ? 'page' : surface === 'map' ? 'map' : 'tinted row'}</FederationButton>
      </div>)}</div>
      <div className="fnd-try"><FederationButton id="focus-probe" variant="secondary">Tab here to see the ring</FederationButton></div>
    </section>

    <section><h2>Charts</h2>
      <div className="fd-panel"><h3>Categorical: which one</h3>
        <ol className="fnd-bars">{SERIES.map((name, index) => <li key={name}><span>{name}</span><i style={{ width: `${92 - index * 9}%`, background: `var(--fd-chart-${index + 1})` }} /></li>)}</ol>
        <div className="fnd-stack" aria-hidden="true">{SERIES.map((name, index) => <i key={name} style={{ background: `var(--fd-chart-${index + 1})` }} />)}</div>
      </div>
      <div className="fnd-grid fnd-ramps">{RAMPS.map(([id, low, high, name]) => <div className="fd-panel" key={id}><h3>{name}</h3><div className="fnd-stack" aria-hidden="true">{[1, 2, 3, 4, 5].map((step) => <i key={step} style={{ background: `var(--fd-chart-${id}-${step})` }} />)}</div><p className="fnd-ends"><span>{low}</span><span>{high}</span></p></div>)}</div>
    </section>
  </main>
}

createRoot(document.getElementById('root')).render(<Page />)
