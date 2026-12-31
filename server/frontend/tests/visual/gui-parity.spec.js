import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { OVNIS_YEAR_ONLY_CASE } from '../../src/test/fixtures/evidenceObject.js';
import { constellationPayload } from '../../src/test/constellationPayload.js';

// GUI capability parity E2E (see .federation/gui-capabilities.json). Every
// active capability's e2e_routes must be reachable from visible navigation and
// render its primary surface against a deterministic, mocked API.

async function mockApi(page, handlers = {}) {
  await page.route('**/api/**', (route) => {
    const url = route.request().url();
    if (url.includes('/apps/public-settings')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'thehub', public_settings: { requires_auth: false } }) });
    }
    for (const [fragment, body] of Object.entries(handlers)) {
      if (url.includes(fragment)) {
        const status = body && body.__status ? body.__status : 200;
        return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      }
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });
}

test.describe('federation shell', () => {
  test('one primary navigation is exposed and marks exactly the current page', async ({ page }) => {
    await mockApi(page);
    await page.goto('/sources', { waitUntil: 'networkidle' });
    // The shared shell renders the sidebar from 768px up, which covers both
    // projects, and a bottom bar below that; only one is ever exposed.
    const navs = page.locator('nav[aria-label="Primary"]:visible');
    await expect(navs).toHaveCount(1);
    const current = navs.first().locator('[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAccessibleName('Sources');
    // /source-monitor shares a prefix with /sources but is its own entry.
    await page.goto('/source-monitor', { waitUntil: 'networkidle' });
    await expect(navs.first().locator('[aria-current="page"]')).toHaveAccessibleName('Source Monitor');
  });

  test('the skip link is the first stop and lands on the page content', async ({ page }) => {
    await mockApi(page);
    await page.goto('/sources', { waitUntil: 'networkidle' });
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
  });

  test('a phone gets a bottom bar of at most five entries, with the rest behind More', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page);
    await page.goto('/sources', { waitUntil: 'networkidle' });
    const nav = page.locator('nav[aria-label="Primary"]:visible');
    await expect(nav).toHaveCount(1);
    const entries = nav.locator('li');
    expect(await entries.count()).toBeLessThanOrEqual(5);
    // Sources is not one of the first four, so More reports the current page.
    const more = nav.getByRole('button', { name: 'More' });
    await expect(more).toHaveAttribute('aria-current', 'page');
    await more.click();
    const sheet = page.getByRole('dialog', { name: 'More' });
    await expect(sheet.getByRole('link', { name: 'Sources', exact: true })).toHaveAttribute('aria-current', 'page');
    // The command palette trigger lives in the sidebar header; on a phone it is here.
    await expect(sheet.getByRole('button', { name: /Search & commands/ })).toBeVisible();
    await sheet.getByRole('link', { name: 'Gates', exact: true }).click();
    await expect(page).toHaveURL(/\/gates$/);
    await expect(sheet).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
});

test.describe('provenance inspector', () => {
  test('is reachable from a producer workspace record and renders the evidence object', async ({ page }) => {
    const asset = { id: 'ent_1', entity_id: 'ent_1', asset_id: 'ent_1', name: 'Persistent utility asset', asset_type: 'utility_asset', municipality: 'Guayama', _producers: ['aguayluz-pr'] };
    const evidence = { ...OVNIS_YEAR_ONLY_CASE, id: 'evo:entities:ent_1', stream: 'entities', producer_record_id: 'ent_1', producer_repo: 'aguayluz-pr', title: 'Persistent utility asset' };
    await mockApi(page, { '/evidence/Entities/ent_1': evidence, '/entities/InfrastructureAssets': [asset] });

    await page.goto('/aguayluz', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Persistent utility asset/ }).first().click();
    await page.getByRole('link', { name: 'Open provenance inspector' }).click();

    await expect(page).toHaveURL(/\/evidence\/Entities\/ent_1$/);
    await expect(page.getByRole('heading', { name: 'Provenance inspector' })).toBeVisible();
    await expect(page.locator('[data-evidence-axis="epistemic_class"]')).toHaveAttribute('data-evidence-value', 'CURATED');
    await expect(page.locator('[data-evidence-axis="temporal_precision"]')).toHaveAttribute('data-evidence-value', 'YEAR_ONLY');
    await expect(page.locator('[data-edge-state="DOCUMENTED"]')).toBeVisible();
  });

  test('a record the Hub does not hold is reported, not substituted', async ({ page }) => {
    await mockApi(page, { '/evidence/Entities/missing': { __status: 404, detail: 'Entities/missing not found' } });
    await page.goto('/evidence/Entities/missing', { waitUntil: 'networkidle' });
    await expect(page.getByRole('alert')).toContainText('The Hub holds no Entities record missing');
    await expect(page.locator('[data-evidence-axis]')).toHaveCount(0);
  });
});

test.describe('AguaYLuz outdoor conditions', () => {
  test('is reachable from the AguaYLuz module and says why a cell has no value', async ({ page }) => {
    const rows = [
      { id: 'ent_out_sj', municipality: 'San Juan', level: 'ELEVATED', rip_current_state: 'REPORTED', rip_current_risk: 'HIGH',
        surf_ft: '5–7', air_quality_state: 'NOT_CONFIGURED', _producers: ['aguayluz-pr'] },
      { id: 'ent_out_x', municipality: 'Ponce', level: 'ELEVATED', _producers: ['skywatcher-pr'] },
    ];
    await mockApi(page, { '/entities/OutdoorConditions': rows });

    await page.goto('/aguayluz', { waitUntil: 'networkidle' });
    await page.getByRole('tab', { name: 'Outdoor Conditions' }).click();
    const panel = page.getByRole('tabpanel');

    await expect(panel.getByText(/Conditions context, not safety advice/)).toBeVisible();
    const row = panel.getByRole('row', { name: /San Juan/ });
    await expect(row.getByText('HIGH')).toBeVisible();
    await expect(row.getByText('5–7 ft')).toBeVisible();
    await expect(row.getByText('NOT_CONFIGURED')).toBeVisible();
    await expect(panel.getByText('Ponce')).toHaveCount(0);
  });
});

test.describe('MoneySweep certified leaderboard consumer', () => {
  test('is discoverable from MoneySweep and preserves certified producer rows', async ({ page }) => {
    const packageHash = 'a'.repeat(64);
    await mockApi(page, {
      '/moneysweep/leaderboards/status': {
        state: 'PASS',
        producerCommit: 'b'.repeat(40),
        rankingContractVersion: 'moneysweep.leaderboard/v1.1',
        ontologyContractVersion: 'moneysweep.financial-category-ontology/v1.1',
        scopeId: 'moneysweep.leaderboard.production-v1',
        categoryCount: 1,
        consumerPackageSha256: packageHash,
      },
      '/moneysweep/leaderboards/top': {
        categoryId: 'debt_issuance',
        metricType: 'DEBT_ISSUED_PAR',
        rows: [
          {
            entityId: 'entity_5204a3d8f84bbfcd',
            entityDisplayName: 'Puerto Rico Sales Tax Financing Corporation',
            entityResolutionState: 'CANONICAL_V1_ENTITY_ID',
            currency: 'USD',
            metricValue: 16314000000,
            rank: 1,
          },
        ],
        consumerState: 'PASS',
        producerCommit: 'b'.repeat(40),
        scopeId: 'moneysweep.leaderboard.production-v1',
        consumerPackageSha256: packageHash,
      },
    });

    await page.goto('/moneysweep', { waitUntil: 'networkidle' });
    await page.getByRole('tab', { name: 'Leaderboards' }).click();

    await expect(page.getByRole('heading', { name: 'Certified Public Debt Issuance' })).toBeVisible();
    await expect(page.getByText('Puerto Rico Sales Tax Financing Corporation')).toBeVisible();
    await expect(page.getByText('entity_5204a3d8f84bbfcd')).toBeVisible();
    await expect(page.getByText('CANONICAL_V1_ENTITY_ID')).toBeVisible();
    await expect(page.getByText(/Package SHA-256:/)).toBeVisible();
  });

  test('switches to the certified ASG plane and preserves source-native accounting', async ({ page }) => {
    const packageHash = 'c'.repeat(64);
    await mockApi(page, {
      '/moneysweep/leaderboards/status': {
        state: 'BLOCKED',
        reason: 'certified debt leaderboard package is not mounted',
      },
      '/moneysweep/asg-leaderboards/status': {
        state: 'PASS',
        producerCommit: 'd'.repeat(40),
        rankingContractVersion: 'moneysweep.leaderboard/v1.1',
        ontologyContractVersion: 'moneysweep.financial-category-ontology/v1.1',
        scopeId: 'moneysweep.leaderboard.asg-emergency-source-native-v1',
        inputRecords: 1431,
        outOfScopeRecords: 1410,
        retainedRecords: 21,
        candidateCount: 10,
        consumerPackageSha256: packageHash,
      },
      '/moneysweep/asg-leaderboards/top': {
        categoryId: 'asg_emergency_purchase_source_native',
        metricType: 'ASG_EMERGENCY_PURCHASE_COST',
        rows: [
          {
            entityId: 'ASG-12345',
            entityDisplayName: 'Proveedor con ID nativo',
            entityResolutionState: 'SOURCE_NATIVE_ID',
            currency: 'USD',
            metricValue: 125000,
            recordCount: 3,
            rank: 1,
          },
        ],
        consumerState: 'PASS',
        producerCommit: 'd'.repeat(40),
        scopeId: 'moneysweep.leaderboard.asg-emergency-source-native-v1',
        scopeBoundary: 'Only purchases with an explicit ASG Licitador ID are ranked.',
        consumerPackageSha256: packageHash,
      },
    });

    await page.goto('/moneysweep', { waitUntil: 'networkidle' });
    await page.getByRole('tab', { name: 'Leaderboards' }).click();
    await page.getByRole('tab', { name: 'ASG emergency purchases' }).click();

    await expect(page.getByRole('heading', { name: 'ASG Emergency Purchases — Source-Native IDs' })).toBeVisible();
    await expect(page.getByText('Proveedor con ID nativo')).toBeVisible();
    await expect(page.getByText('ASG-12345')).toBeVisible();
    await expect(page.getByText('SOURCE_NATIVE_ID')).toBeVisible();
    await expect(page.getByText('3 retained purchases')).toBeVisible();
    await expect(page.getByText(/1431 records = 1410 explicit identity exclusions \+ 21 retained source-native rows/)).toBeVisible();
    await expect(page.getByText(/Package SHA-256:/)).toBeVisible();
  });

  test('renders exact ASG consumer at desktop and iPhone width without overflow or sub-44px tabs', async ({ page }, testInfo) => {
    const packageHash = '6ecdad09a48cdbd4ae1076138a9b5017a5be82608b489871a50ce0d599680337';
    await mockApi(page, {
      '/moneysweep/leaderboards/status': {
        state: 'BLOCKED',
        reason: 'certified debt leaderboard package is not mounted',
      },
      '/moneysweep/asg-leaderboards/status': {
        state: 'PASS',
        producerCommit: 'e963f4258a78c9b30427df7a7e9b4edf83f00692',
        rankingContractVersion: 'moneysweep.leaderboard/v1.1',
        ontologyContractVersion: 'moneysweep.financial-category-ontology/v1.1',
        scopeId: 'moneysweep.leaderboard.asg-emergency-source-native-v1',
        inputRecords: 1431,
        outOfScopeRecords: 1410,
        retainedRecords: 21,
        candidateCount: 10,
        consumerPackageSha256: packageHash,
      },
      '/moneysweep/asg-leaderboards/top': {
        categoryId: 'asg_emergency_purchase_source_native',
        metricType: 'ASG_EMERGENCY_PURCHASE_COST',
        rows: [{
          entityId: 'asg_licitador_id:23388',
          entityDisplayName: 'Sonnell Truck Center LLC',
          entityResolutionState: 'SOURCE_NATIVE_ASG_LICITADOR_ID',
          currency: 'USD',
          metricValue: 1744085,
          recordCount: 1,
          rank: 1,
        }],
        consumerState: 'PASS',
        producerCommit: 'e963f4258a78c9b30427df7a7e9b4edf83f00692',
        scopeId: 'moneysweep.leaderboard.asg-emergency-source-native-v1',
        scopeBoundary: 'Only purchases with an explicit ASG Licitador ID are ranked.',
        consumerPackageSha256: packageHash,
      },
    });

    for (const viewport of [
      { name: 'desktop', width: 1280, height: 800 },
      { name: 'iphone393', width: 393, height: 852 },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto('/moneysweep', { waitUntil: 'networkidle' });
      await page.getByRole('tab', { name: 'Leaderboards' }).click();
      await page.getByRole('tab', { name: 'ASG emergency purchases' }).click();

      await expect(page.getByRole('heading', { name: 'ASG Emergency Purchases — Source-Native IDs' })).toBeVisible();
      await expect(page.getByText('Sonnell Truck Center LLC')).toBeVisible();
      await expect(page.getByText('asg_licitador_id:23388')).toBeVisible();
      await expect(page.getByText('SOURCE_NATIVE_ASG_LICITADOR_ID')).toBeVisible();
      await expect(page.getByText('1 retained purchase')).toBeVisible();
      await expect(page.getByText(/1431 records = 1410 explicit identity exclusions \+ 21 retained source-native rows/)).toBeVisible();
      await expect(page.getByText(new RegExp(packageHash.slice(0, 24)))).toBeVisible();

      const geometry = await page.evaluate(() => {
        const root = document.documentElement;
        const tabs = [...document.querySelectorAll('[role="tab"]')]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            return r.width > 0 && r.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
          })
          .map((el) => {
            const r = el.getBoundingClientRect();
            return { label: el.textContent?.trim() || '', width: r.width, height: r.height };
          });
        const intentionalScroller = (el) => {
          let node = el;
          while (node && node !== document.body) {
            const style = getComputedStyle(node);
            if ((style.overflowX === 'auto' || style.overflowX === 'scroll') && node.scrollWidth > node.clientWidth + 1) return true;
            node = node.parentElement;
          }
          return false;
        };
        const offenders = [...document.querySelectorAll('body *')]
          .map((el) => ({ el, rect: el.getBoundingClientRect() }))
          .filter(({ el, rect }) => rect.width > 0 && (rect.right > root.clientWidth + 1 || rect.left < -1) && !intentionalScroller(el))
          .slice(0, 30)
          .map(({ el, rect }) => ({
            tag: el.tagName.toLowerCase(),
            className: typeof el.className === 'string' ? el.className.slice(0, 180) : '',
            text: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 100),
            left: Math.round(rect.left),
            right: Math.round(rect.right),
            width: Math.round(rect.width),
            scrollWidth: el.scrollWidth,
            clientWidth: el.clientWidth,
          }));
        return {
          clientWidth: root.clientWidth,
          scrollWidth: root.scrollWidth,
          overflowPx: Math.max(0, root.scrollWidth - root.clientWidth),
          tabs,
          offenders,
        };
      });

      await page.screenshot({
        path: testInfo.outputPath(`moneysweep-asg-${viewport.width}x${viewport.height}.png`),
        fullPage: true,
      });

      expect(
        geometry.overflowPx,
        `${viewport.name} document overflow; geometry=${JSON.stringify(geometry)}`,
      ).toBe(0);
      expect(geometry.tabs.length).toBeGreaterThanOrEqual(7);
      for (const tab of geometry.tabs) {
        expect(tab.height, `${viewport.name} tab "${tab.label}" height`).toBeGreaterThanOrEqual(44);
      }
    }
  });

  test('shows the ASG producer blocker without synthesizing ranking rows', async ({ page }) => {
    await mockApi(page, {
      '/moneysweep/leaderboards/status': {
        state: 'BLOCKED',
        reason: 'certified debt leaderboard package is not mounted',
      },
      '/moneysweep/asg-leaderboards/status': {
        state: 'BLOCKED',
        reason: 'certified ASG MoneySweep leaderboard package is not mounted',
      },
    });

    await page.goto('/moneysweep', { waitUntil: 'networkidle' });
    await page.getByRole('tab', { name: 'Leaderboards' }).click();
    await page.getByRole('tab', { name: 'ASG emergency purchases' }).click();

    await expect(page.getByRole('heading', { name: 'ASG Emergency Purchases — Source-Native IDs' })).toBeVisible();
    await expect(page.getByText('BLOCKED')).toBeVisible();
    await expect(page.getByText('certified ASG MoneySweep leaderboard package is not mounted')).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
  });

  test('shows fail-closed producer status instead of synthetic ranking rows', async ({ page }) => {
    await mockApi(page, {
      '/moneysweep/leaderboards/status': {
        state: 'BLOCKED',
        reason: 'certified MoneySweep leaderboard package is not mounted',
      },
    });

    await page.goto('/moneysweep', { waitUntil: 'networkidle' });
    await page.getByRole('tab', { name: 'Leaderboards' }).click();

    await expect(page.getByRole('heading', { name: 'Certified Public Debt Issuance' })).toBeVisible();
    await expect(page.getByText('BLOCKED')).toBeVisible();
    await expect(page.getByText(/fail-closed until TheHub trusts/)).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
  });
});

const SEARCH_RESPONSE = {
  query: 'laguna cartagena', terms: ['laguna', 'cartagena'], type: 'ALL', type_status: 'OK', query_status: 'OK',
  include_synthetic: false, indexed_records: 42, matched: 2, excluded_synthetic: 1, total: 1, next_cursor: null,
  producers: [
    { producer: 'spiderweb-pr', status: 'AVAILABLE', indexed_records: 12 },
    { producer: 'moneysweep-pr', status: 'NO_DATA', indexed_records: 0 },
  ],
  results: [{
    evidence_id: 'evo:entities:ent_1', stream: 'entities', collection: 'Entities', record_id: 'ent_1', kind: 'ENTITY',
    title: 'Laguna Cartagena', type: 'wetland', producers: ['spiderweb-pr'], synthetic: false,
    declared_epistemic_class: 'CURATED', source_ids: [], evidence_href: '/evidence/Entities/ent_1', entity_href: '/entity/ent_1',
  }],
};

const COMPOSITION = {
  contract: 'federation-entity-composition-v1',
  contract_status: 'CANDIDATE',
  anchor: { ...OVNIS_YEAR_ONLY_CASE, id: 'evo:entities:ent_1', stream: 'entities', producer_record_id: 'ent_1',
            producer_repo: 'spiderweb-pr', canonical_type: 'entity:wetland', title: 'Laguna Cartagena' },
  identity: { identity_state: 'UNRESOLVED', identity_scope: 'PRODUCER_LOCAL', identity_basis: 'no identity adjudication',
              registry_status: 'NOT_CONFIGURED', members: [{ producer: 'spiderweb-pr', collection: 'Entities', record_id: 'ent_1' }] },
  sections: [{ producer: 'spiderweb-pr', status: 'AVAILABLE', relationship_count: 1, linked_record_count: 0 }],
  relationships: [{
    evidence_id: 'evo:correlations:rel_2', collection: 'Correlations', record_id: 'rel_2', relationship_type: 'spatial_proximity',
    direction: 'INBOUND', counterpart: { record_id: 'ent_9', title: null, resolved: false, entity_href: null },
    edge_state: 'CANDIDATE', edge_basis: "hub correlation on weak basis 'location'", producers: ['thehub-pr'],
    synthetic: false, match_basis: 'location', evidence_href: '/evidence/Correlations/rel_2',
  }],
  linked_records: [],
  truncated: { relationships: false, linked_records: false },
  limits: { relationships: 200, linked_records: 200 },
};

// The sidebar is rendered from 768px up, so at both project widths the primary
// navigation is on screen and needs no opening.
async function openPrimaryNav(page) {
  return page.locator('nav[aria-label="Primary"]:visible').first();
}

test.describe('federated search', () => {
  test('is reachable from navigation and deep-links every result to its provenance', async ({ page }) => {
    await mockApi(page, { '/search': SEARCH_RESPONSE });
    await page.goto('/sources', { waitUntil: 'networkidle' });
    await (await openPrimaryNav(page)).getByRole('link', { name: 'Search', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Search the Federation' })).toBeVisible();

    await page.getByLabel('Search query').fill('laguna cartagena');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page).toHaveURL(/\/search\?q=laguna\+cartagena$/);
    await expect(page.locator('[data-search-summary]')).toContainText('1 synthetic excluded');
    const result = page.locator('[data-search-result="evo:entities:ent_1"]');
    await expect(result.getByRole('link', { name: 'Provenance' })).toHaveAttribute('href', '/evidence/Entities/ent_1');
    await expect(page.locator('[data-producer-status="NO_DATA"]')).toContainText('moneysweep-pr');
  });

  test('a finding search says no finding is recorded', async ({ page }) => {
    await mockApi(page, { '/search': { ...SEARCH_RESPONSE, type: 'FINDING', type_status: 'NO_FINDINGS_RECORDED', results: [], total: 0, matched: 0, excluded_synthetic: 0 } });
    await page.goto('/search?q=laguna&type=FINDING', { waitUntil: 'networkidle' });
    await expect(page.locator('[data-type-status="NO_FINDINGS_RECORDED"]')).toBeVisible();
    await expect(page.locator('[data-search-result]')).toHaveCount(0);
  });
});

test.describe('command palette', () => {
  test('opens with Ctrl+K and navigates to a page', async ({ page }) => {
    await mockApi(page);
    await page.goto('/sources', { waitUntil: 'networkidle' });
    await page.keyboard.press('Control+k');
    const input = page.getByRole('combobox', { name: 'Command, search or record' });
    await expect(input).toBeFocused();
    await input.fill('control ledgers');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/control$/);
    await expect(input).toHaveCount(0);
  });

  test('jumps the map to typed coordinates through a deep link', async ({ page }) => {
    await mockApi(page);
    await page.goto('/sources', { waitUntil: 'networkidle' });
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox').fill('18.2, -66.5');
    await page.getByRole('option', { name: /Jump the map to 18.2, -66.5/ }).click();
    await expect(page).toHaveURL(/\/gis\?lat=18\.2&lon=-66\.5$/);
    await expect(page.locator('[data-map-deep-link]')).toContainText('Centred on 18.2, -66.5');
  });
});

test.describe('entity page', () => {
  test('is reachable from a search result and never upgrades a proximity edge', async ({ page }) => {
    await mockApi(page, { '/search': SEARCH_RESPONSE, '/entity/ent_1': COMPOSITION });
    await page.goto('/search?q=laguna+cartagena', { waitUntil: 'networkidle' });
    await page.getByRole('link', { name: 'Entity composition' }).click();
    await expect(page).toHaveURL(/\/entity\/ent_1$/);
    await expect(page.getByRole('heading', { name: 'Laguna Cartagena' })).toBeVisible();
    await expect(page.locator('[data-registry-status="NOT_CONFIGURED"]')).toBeVisible();
    await expect(page.locator('[data-edge-state="CANDIDATE"]')).toBeVisible();
    await expect(page.getByText(/Not held by the Hub/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Full provenance' })).toHaveAttribute('href', '/evidence/Entities/ent_1');
  });

  test('an entity the Hub does not hold is reported, not substituted', async ({ page }) => {
    await mockApi(page, { '/entity/ent_missing': { __status: 404, detail: 'Entities/ent_missing not found' } });
    await page.goto('/entity/ent_missing', { waitUntil: 'networkidle' });
    await expect(page.getByRole('alert')).toContainText('The Hub holds no entity ent_missing');
  });
});

const TIMELINE_EVENT = {
  evidence_id: 'evo:observations:obs_1', observation_id: 'obs_1', entity_id: 'ent_1', case_id: 'PRUAP-0001',
  title: 'Offshore', category: 'USO', environment: 'underwater', date: '1927-10-06', time: null,
  temporal_precision: 'DATE_ONLY', era: '1920s', narrative: 'Shipping barge crew reported a submerged blue light.',
  place: { municipality: null, location_name: 'Offshore' }, evidence_tier: 'T3', source_id: 'src_1',
  source: { source_id: 'src_1', name: 'Dartmouth Alumni Magazine', url: 'https://example.org/article', evidence_href: '/evidence/Sources/src_1' },
  producers: ['ovnis-pr'], synthetic: false, findings: [],
  evidence_href: '/evidence/Observations/obs_1', entity_href: '/entity/ent_1',
};
const TIMELINE_RESPONSE = {
  contract: 'federation-event-timeline-v1', producer: 'ovnis-pr', producer_status: 'AVAILABLE', sort: 'oldest',
  categories: [{ category: 'UAP', count: 1 }, { category: 'USO', count: 1 }], selected_categories: [],
  findings_only: false, include_synthetic: false, loaded_events: 2, excluded_synthetic: 0, matched: 2, undated: 0,
  findings_total: 0, findings_status: 'NO_FINDINGS_RECORDED',
  events: [TIMELINE_EVENT, {
    ...TIMELINE_EVENT, evidence_id: 'evo:observations:obs_2', observation_id: 'obs_2', entity_id: 'ent_2', case_id: null,
    title: 'Cabo Rojo', category: 'UAP', date: '1967', temporal_precision: 'YEAR_ONLY', era: '1960s',
    evidence_href: '/evidence/Observations/obs_2', entity_href: '/entity/ent_2',
  }],
  next_cursor: null,
};

test.describe('event timeline', () => {
  test('is reachable from navigation and keeps each date at its recorded precision', async ({ page }) => {
    await mockApi(page, { '/timeline': TIMELINE_RESPONSE });
    await page.goto('/sources', { waitUntil: 'networkidle' });
    await (await openPrimaryNav(page)).getByRole('link', { name: 'Timeline', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Event Timeline' })).toBeVisible();
    await expect(page.locator('[data-timeline-summary]')).toContainText("2 events in this Hub's store");
    const yearOnly = page.locator('[data-timeline-event="obs_2"]');
    await expect(yearOnly.locator('time')).toHaveText('1967');
    await expect(yearOnly.locator('[data-temporal-precision]')).toHaveText('year only');
    await expect(page.locator('[data-timeline-event="obs_1"]').getByRole('link', { name: 'Provenance', exact: true }))
      .toHaveAttribute('href', '/evidence/Observations/obs_1');
    await page.getByRole('button', { name: 'Newest first' }).click();
    await expect(page).toHaveURL(/\/timeline\?sort=newest$/);
  });

  test('findings-only mode says no findings are recorded', async ({ page }) => {
    await mockApi(page, { '/timeline': { ...TIMELINE_RESPONSE, findings_only: true, events: [], matched: 0 } });
    await page.goto('/timeline?findings=1', { waitUntil: 'networkidle' });
    await expect(page.locator('[data-findings-status="NO_FINDINGS_RECORDED"]')).toBeVisible();
    await expect(page.locator('[data-timeline-event]')).toHaveCount(0);
  });
});

test.describe('federation constellation', () => {
  test('is reachable from navigation and toggles between the code and the content it moves', async ({ page }) => {
    await mockApi(page, { '/constellation': constellationPayload });
    await page.goto('/sources', { waitUntil: 'networkidle' });
    await (await openPrimaryNav(page)).getByRole('link', { name: 'Constellation', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Federation Constellation' })).toBeVisible();
    await expect(page.locator('[data-stage-title]')).toHaveText('SIGNAL INTAKE');
    await expect(page.locator('[data-stage-caption="signal-intake"]').getByText('Captura de señales · Centinelas')).toBeVisible();
    await expect(page.getByRole('img', { name: /code lens\. Stage 1 of 3/ })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Edge legend, code lens' })).toContainText('HANDOFF');

    await page.getByRole('button', { name: 'Content' }).click();
    await expect(page.locator('[data-constellation-lens="content"]')).toBeVisible();
    await expect(page.getByRole('list', { name: 'Edge legend, content lens' })).toContainText('RECORDS');
    await expect(page).toHaveURL(/lens=content/);

    await page.getByRole('button', { name: 'Next stage' }).click();
    await expect(page.locator('[data-stage-title]')).toHaveText('HUB AGGREGATE');
    await page.getByRole('region', { name: 'Nodes in this stage' }).getByRole('button', { name: /^observations/ }).click();
    const details = page.locator('[data-constellation-details="content:thehub:stream:observations"]');
    await expect(details).toContainText('572');
    await details.getByRole('button', { name: /aggregate/ }).click();
    await expect(page.locator('[data-constellation-lens="code"]')).toBeVisible();
    await expect(page.locator('[data-constellation-details="thehub.aggregate"]')).toContainText('src/hub/aggregate.py');
    await expect(page).toHaveURL(/node=thehub\.aggregate/);
  });

  test('a deep link opens a content node with its real sample records', async ({ page }) => {
    await mockApi(page, { '/constellation': constellationPayload });
    await page.goto('/constellation?lens=content&stage=signal-intake&node=content:centinelas:observations', { waitUntil: 'networkidle' });
    const sample = page.locator('[data-constellation-sample="obs_004a"]');
    await expect(sample).toContainText('Municipio adjudica contrato del acueducto');
    await expect(sample.getByRole('link', { name: 'Provenance' })).toHaveAttribute('href', '/evidence/Observations/obs_004a');
    await page.getByRole('button', { name: 'Play tour' }).click();
    await expect(page.getByRole('button', { name: 'Pause' })).toHaveAttribute('aria-pressed', 'true');
  });
});

const RESEARCH_KINDS = ['topics', 'findings', 'hypotheses', 'contradictions', 'adjudications', 'queue', 'episodes', 'reports'];
const RESEARCH_OVERVIEW = {
  contract: 'federation-research-v1', producer: 'ovnis-pr', producer_status: 'AVAILABLE', include_synthetic: false, topics: [],
  kinds: {
    ...Object.fromEntries(RESEARCH_KINDS.map((k) => [k, { total: 0, kind_status: 'NONE_RECORDED', status_counts: {} }])),
    adjudications: { total: 1, kind_status: 'RECORDED', status_counts: { CANDIDATE: 1 }, computed_candidates: 1, curated_decisions: 0 },
    reports: { total: 1, kind_status: 'RECORDED', status_counts: { NONE: 1 } },
  },
};
const RESEARCH_PAIR = {
  kind: 'adjudications', record_id: 'ADJ-C-1', entity_id: 'ent_p', status: 'CANDIDATE', origin: 'COMPUTED', epistemic_class: 'COMPUTED',
  case_ids: ['PRUAP-0001', 'PRUAP-0002'], producers: ['ovnis-pr'], synthetic: false,
  attributes: { case_a: 'PRUAP-0001', case_b: 'PRUAP-0002', status: 'CANDIDATE', origin: 'COMPUTED',
                signals: { date_relation: 'COMPATIBLE_PRECISION', place_basis: 'MUNICIPALITY', narrative_similarity: 0.3, same_source: false } },
};
const RESEARCH_REPORT = {
  kind: 'reports', record_id: 'RPT-PRUAP-0001', case_ids: ['PRUAP-0001'], attributes: { report: {
    report_id: 'RPT-PRUAP-0001', case_id: 'PRUAP-0001', case: { date_local: '1972', temporal_precision: 'YEAR_ONLY', location_name: 'Aguadilla coast', object_type: 'UAP' },
    evidence_ids: { entity: 'evo:entities:ent_c', observation: 'evo:observations:obs_c', source: 'evo:sources:src_c' },
    linked: { manifestation_candidates: ['ADJ-C-1'] }, unresolved: [{ kind: 'UNADJUDICATED_DUPLICATE_CANDIDATE', detail: 'may record the same event as PRUAP-0002; not yet reviewed', ref: 'ADJ-C-1' }],
    receipt: { run_id: 'run_e2e', report_sha256: 'a'.repeat(64), snapshot_id: `sha256:${'b'.repeat(64)}`, created_at: '2026-10-03T00:00:00Z' } } },
};
const RESEARCH_CASE = {
  contract: 'federation-research-v1',
  case: { case_id: 'PRUAP-0001', entity_id: 'ent_c', title: 'Aguadilla coast', category: 'UAP', date: '1972', time: null,
          temporal_precision: 'YEAR_ONLY', place: { municipality: null, location_name: 'Aguadilla coast' }, evidence_tier: 'T3',
          narrative: 'Lights over the water.', entity_href: '/entity/ent_c', evidence_href: '/evidence/Entities/ent_c' },
  source: null, report_status: 'HELD', report: RESEARCH_REPORT.attributes.report, unresolved: RESEARCH_REPORT.attributes.report.unresolved,
  findings: [], hypotheses: [], contradictions: [], queue: [], episodes: [],
  adjudications: [{ ...RESEARCH_PAIR, reviewed: false, other_case: { case_id: 'PRUAP-0002', held: false } }],
};
function researchPage(kind, records) {
  return { contract: 'federation-research-v1', kind, kind_status: records.length ? 'RECORDED' : 'NONE_RECORDED',
           total: records.length, matched: records.length, records, next_cursor: null };
}
const RESEARCH_HANDLERS = {
  '/research/case/PRUAP-0001': RESEARCH_CASE,
  '/research/records/adjudications': researchPage('adjudications', [RESEARCH_PAIR]),
  '/research/records/reports': researchPage('reports', [RESEARCH_REPORT]),
  '/research/records/': researchPage('topics', []),
  '/research?': RESEARCH_OVERVIEW,
};

test.describe('research hub', () => {
  test('is reachable from navigation, says empty ledgers are empty, and keeps computed pairs as candidates', async ({ page }) => {
    await mockApi(page, RESEARCH_HANDLERS);
    await page.goto('/sources', { waitUntil: 'networkidle' });
    await (await openPrimaryNav(page)).getByRole('link', { name: 'Research', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Research Hub' })).toBeVisible();
    await expect(page.locator('[data-empty-ledger]')).toContainText('No topics are recorded in the OVNIS research ledger yet');
    await page.getByRole('tab', { name: 'Duplicate candidates' }).click();
    await expect(page).toHaveURL(/\/research\?tab=candidates$/);
    const pair = page.locator('[data-research-record="ADJ-C-1"]');
    await expect(pair.locator('[data-record-status="CANDIDATE"]')).toContainText('computed, not reviewed');
    await pair.getByRole('link', { name: 'PRUAP-0001' }).click();
    await expect(page).toHaveURL(/\/research\/case\/PRUAP-0001$/);
    await expect(page.getByRole('heading', { name: 'Case PRUAP-0001' })).toBeVisible();
    await expect(page.locator('[data-case-record] [data-temporal-precision]')).toHaveText('(year only)');
    await expect(page.locator('[data-report-receipt]')).toContainText('run_e2e');
  });

  test('the OVNIS reports workspace deep-links each report to its case', async ({ page }) => {
    await mockApi(page, RESEARCH_HANDLERS);
    await page.goto('/ovnis?tab=reports', { waitUntil: 'networkidle' });
    const row = page.locator('[data-report-row="PRUAP-0001"]');
    await expect(row).toContainText('1972');
    await row.getByRole('link', { name: 'Open report' }).click();
    await expect(page).toHaveURL(/\/research\/case\/PRUAP-0001$/);
  });
});

function spatialFeature(stream, recordId, category, producer, precision, lon, lat, title) {
  const collection = stream === 'alerts' ? 'Alerts' : 'Entities';
  return {
    type: 'Feature', id: `evo:${stream}:${recordId}`, geometry: { type: 'Point', coordinates: [lon, lat] },
    properties: { evidence_id: `evo:${stream}:${recordId}`, stream, collection, record_id: recordId, title, category, object_type: null,
      producer, producers: [producer], geometry_precision: precision, geometry_basis: null, municipality: null, synthetic: false,
      evidence_href: `/evidence/${collection}/${recordId}`, entity_href: stream === 'entities' ? `/entity/${recordId}` : null },
  };
}
const SPATIAL_FEATURES = {
  contract: 'federation-spatial-features-v1', type: 'FeatureCollection', bbox_filter: null, include_synthetic: false,
  loaded: 10, matched: 3, truncated: false, outside_bbox: 0, excluded_synthetic: 1,
  features: [
    spatialFeature('alerts', 'alrt_c', 'CONTAMINATION', 'aguayluz-pr', 'REPRESENTATIVE_POINT', -66.1, 18.4, 'Boil water notice'),
    spatialFeature('entities', 'ent_m', 'mineral_occurrence', 'spiderweb-pr', 'OBSERVED_POINT', -66.5, 18.2, 'Manganese occurrence'),
    spatialFeature('entities', 'ent_s', 'sensor_site', 'skywatcher-pr', 'INTERPRETED_POINT', -65.4, 18.1, 'Receiver site'),
  ],
  categories: [
    { producer: 'aguayluz-pr', stream: 'alerts', category: 'CONTAMINATION', count: 1 },
    { producer: 'skywatcher-pr', stream: 'entities', category: 'sensor_site', count: 1 },
    { producer: 'spiderweb-pr', stream: 'entities', category: 'mineral_occurrence', count: 1 },
  ],
  precision_counts: { INTERPRETED_POINT: 1, OBSERVED_POINT: 1, REPRESENTATIVE_POINT: 1 },
  coordinates_without_point_precision: { 'ovnis-pr': 5 },
  not_drawn: [{ producer: 'ovnis-pr', stream: 'observations', category: 'uap_case', count: 6,
    coordinates_without_point_precision: 5, municipality_recorded: 4, object_type_counts: { Mutilation: 2, UAP: 4 } }],
  area_references: [
    { producer: 'ovnis-pr', stream: 'observations', category: 'uap_case', municipality_as_recorded: 'southwest', count: 2, object_type_counts: { UAP: 2 } },
    { producer: 'ovnis-pr', stream: 'observations', category: 'uap_case', municipality_as_recorded: 'vieques', count: 2, object_type_counts: { Mutilation: 1, UAP: 1 } },
  ],
};
const SPATIAL_INTEL = {
  contract: 'federation-spatial-features-v1', point: { lat: 18.4, lon: -66.1 }, radius_m: 1000, nearby_total: 1,
  nearby: [{ ...SPATIAL_FEATURES.features[0].properties, distance_m: 0, distance_basis: 'distance to a representative point, not to the feature itself' }],
  nearby_truncated: false, category_counts: { CONTAMINATION: 1 }, municipality: null, municipality_area_references: [],
  distance_basis: 'great-circle distance to each mapped point',
};

// TIGERweb municipios 2025 (count gate: 78). Vieques is real-shaped; the rest are
// small offshore squares so the gate and identity checks see a full layer.
function municipioPage() {
  const square = (minLon, minLat, size) => [[[minLon, minLat], [minLon + size, minLat], [minLon + size, minLat + size], [minLon, minLat + size], [minLon, minLat]]];
  const features = [{ type: 'Feature', properties: { OBJECTID: 1, NAME: 'Vieques Municipio', BASENAME: 'Vieques', GEOID: '72147' },
    geometry: { type: 'Polygon', coordinates: square(-65.6, 18.05, 0.15) } }];
  for (let i = 2; i <= 78; i += 1) {
    features.push({ type: 'Feature', properties: { OBJECTID: i, NAME: `Municipio ${i} Municipio`, BASENAME: `Municipio ${i}` },
      geometry: { type: 'Polygon', coordinates: square(-68 + i * 0.01, 17.0, 0.005) } });
  }
  return { type: 'FeatureCollection', features };
}

async function mockMapProviders(page) {
  await page.route(/^https:\/\/(?:a\.basemaps\.cartocdn\.com|tile\.openstreetmap\.org|basemap\.nationalmap\.gov)\//, (route) => route.fulfill({ status: 204 }));
  await page.route('https://tigerweb.geo.census.gov/**', (route) => {
    const body = route.request().url().includes('returnCountOnly') ? { count: 78 } : municipioPage();
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
  });
}

test.describe('property map', () => {
  test('is reachable from the GIS workspace, draws by declared precision and outlines only municipios', async ({ page }) => {
    await mockApi(page, { '/spatial/intel': SPATIAL_INTEL, '/spatial/features': SPATIAL_FEATURES });
    await mockMapProviders(page);
    await page.goto('/sources', { waitUntil: 'networkidle' });
    await (await openPrimaryNav(page)).getByRole('link', { name: 'GIS Workspace', exact: true }).click();
    await page.getByRole('button', { name: 'Property Map', exact: true }).click();
    await expect(page).toHaveURL(/\/gis\?view=property-map$/);
    await expect(page.locator('[data-property-map-summary]')).toContainText('3 of 10 loaded records drawn · 6 not drawn · 1 synthetic excluded');
    const canvas = page.getByTestId('property-map-canvas');
    await expect(canvas).toHaveAttribute('data-map-ready', 'true', { timeout: 30000 });
    await expect(canvas).toHaveAttribute('data-feature-count', '3');
    // MapLibre's worker must actually draw them (the built app once shipped without it).
    await expect(canvas).toHaveAttribute('data-drawn-count', '3', { timeout: 30000 });
    await expect(page.locator('[data-map-origin]')).toContainText('fitted to Puerto Rico, Vieques and Culebra');

    const area = page.locator('[data-area-references]');
    await expect(area.locator('[data-area-reference-counter]')).toHaveText('2 of 6 record no municipality and are not mapped; 4 record a place value.');
    await area.getByRole('button', { name: 'Load municipio boundaries (TIGERweb 2025)' }).click();
    await expect(area.locator('[data-outlined-municipio="Vieques"]')).toContainText('Vieques: 2 (recorded as vieques)');
    await expect(area.locator('[data-unmatched-values]')).toContainText('“southwest”: 2');
    await expect(page.locator('[data-boundary-provenance]')).toContainText(/Snapshot SHA-256 [0-9a-f]{64}/);

    await page.getByRole('button', { name: /Boil water notice/ }).click();
    await expect(page.locator('[data-selected-precision="REPRESENTATIVE_POINT"]')).toContainText('Representative point');
    await expect(page.locator('[data-intel-total]')).toContainText('1 mapped record within 1.00 km');
    await expect(page.locator('[data-intel-row="evo:alerts:alrt_c"]')).toContainText('not to the feature itself');

    await canvas.click({ position: { x: 40, y: 40 } });
    await expect(page.locator('[data-intel-point]')).toBeVisible();
  });

  test('a map deep link starts Location Intel at the linked point', async ({ page }) => {
    await mockApi(page, { '/spatial/intel': SPATIAL_INTEL, '/spatial/features': SPATIAL_FEATURES });
    await mockMapProviders(page);
    await page.goto('/gis?view=property-map&lat=18.1&lon=-65.4');
    await expect(page.locator('[data-intel-point]')).toHaveText('18.10000, -65.40000 (WGS84)');
    await expect(page.locator('[data-map-origin]')).toContainText('18.1000, -65.4000 · zoom 12.0 from the map link');
    await expect(page.locator('[data-intel-municipio]')).toHaveText('Not determined: the municipio boundary layer is not loaded.');
    await expect(page.locator('[data-intel-total]')).toContainText('1 mapped record within 1.00 km');
  });
});

// Digital Twin: CUDEM tiles are synthesized per requested tile name (bounds from
// the name, like the real NOAA tiles) and served the way NOAA's S3 bucket serves
// them (206 for one byte range, CORS open, Content-Range not exposed), so the
// real reader, terrain provider and elevation readout run without the network.
const TWIN_FEATURES = {
  ...SPATIAL_FEATURES,
  undated: 1,
  time_extent: { start: '2001-02-03T00:00:00.000Z', end: '2019-12-31T00:00:00.000Z' },
  features: [
    { ...SPATIAL_FEATURES.features[0], properties: { ...SPATIAL_FEATURES.features[0].properties, time_start: '2019-10-01T00:00:00.000Z', time_end: '2019-12-31T00:00:00.000Z', temporal_state: 'HISTORICAL' } },
    { ...SPATIAL_FEATURES.features[1], properties: { ...SPATIAL_FEATURES.features[1].properties, time_start: null, time_end: null, temporal_state: 'UNKNOWN' } },
    { ...SPATIAL_FEATURES.features[2], properties: { ...SPATIAL_FEATURES.features[2].properties, time_start: '2001-02-03T00:00:00.000Z', time_end: '2001-02-03T23:59:59.999Z', temporal_state: 'HISTORICAL' } },
  ],
};

// Serves a file the way NOAA's bucket and the PROJ CDN do: 206 for one byte range, CORS open.
function serveRanges(route, file) {
  const range = /^bytes=(\d+)-(\d+)$/.exec(route.request().headers().range || '');
  if (!range) return route.fulfill({ status: 200, contentType: 'image/tiff', headers: { 'Access-Control-Allow-Origin': '*' }, body: file });
  const start = Number(range[1]);
  const end = Math.min(Number(range[2]), file.length - 1);
  return route.fulfill({
    status: 206, contentType: 'image/tiff', body: file.subarray(start, end + 1),
    headers: { 'Access-Control-Allow-Origin': '*', 'Content-Range': `bytes ${start}-${end}/${file.length}` },
  });
}

async function mockCudem(page) {
  const { writeArrayBuffer } = await import('geotiff');
  const { tileBounds } = await import('../../src/gis/cudem.js');
  await page.route('https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/**', (route) => {
    const name = route.request().url().split('/').pop();
    const [west, south, east, north] = tileBounds(name);
    const pixels = 64;
    const values = new Float32Array(pixels * pixels).map((_, index) => 100 + Math.floor(index / pixels) * 10);
    return serveRanges(route, Buffer.from(writeArrayBuffer(values, {
      width: pixels, height: pixels, BitsPerSample: [32], SampleFormat: [3],
      ModelPixelScale: [(east - west) / pixels, (north - south) / pixels, 0],
      ModelTiepoint: [0, 0, 0, west, north, 0], GeographicTypeGeoKey: 4269,
    })));
  });
}

// GEOID18's layout (301 x 361 nodes at 1 arc-minute, longitudes 0-360, PixelIsPoint) holding N = -40 m.
async function mockGeoid(page) {
  const { writeArrayBuffer } = await import('geotiff');
  const file = Buffer.from(writeArrayBuffer(new Float32Array(301 * 361).fill(-40), {
    width: 301, height: 361, BitsPerSample: [32], SampleFormat: [3],
    ModelPixelScale: [1 / 60, 1 / 60, 0], ModelTiepoint: [0, 0, 0, 291, 21, 0],
    GeographicTypeGeoKey: 6318, GTRasterTypeGeoKey: 2,
  }));
  await page.route('https://cdn.proj.org/us_noaa_g2018p0.tif', (route) => serveRanges(route, file));
}

// SIGE's karst layer (sumideros): a count query, then GeoJSON pages, as the registry's acquisition gates expect.
async function mockSige(page) {
  await page.route('https://sige.pr.gov/**', (route) => {
    const body = route.request().url().includes('returnCountOnly')
      ? { count: 1 }
      : {
        type: 'FeatureCollection',
        features: [{
          type: 'Feature', properties: { OBJECTID: 1, NOMBRE: 'Sumidero de prueba' },
          geometry: { type: 'Polygon', coordinates: [[[-66.3, 18.1], [-66.2, 18.1], [-66.2, 18.3], [-66.3, 18.3], [-66.3, 18.1]]] },
        }],
      };
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
  });
}

// Nine records of one category: six inside the study box, three inside the control box.
const AOI_FEATURES = {
  contract: 'federation-spatial-features-v1', type: 'FeatureCollection', loaded: 9, matched: 9, truncated: false, excluded_synthetic: 0, outside_bbox: 0,
  features: [
    ...Array.from({ length: 6 }, (_, i) => [`s${i}`, -66.55 + i * 0.02]),
    ...Array.from({ length: 3 }, (_, i) => [`c${i}`, -65.95 + i * 0.05]),
  ].map(([id, lon]) => ({
    type: 'Feature', id: `evo:entities:${id}`, geometry: { type: 'Point', coordinates: [lon, 18.2] },
    properties: {
      evidence_id: `evo:entities:${id}`, title: id, category: 'utility_asset', stream: 'entities', producer: 'aguayluz-pr', producers: ['aguayluz-pr'],
      geometry_precision: 'OBSERVED_POINT', geometry_basis: null, municipality: null, object_type: null, synthetic: false,
      evidence_href: `/evidence/Entities/${id}`, entity_href: null, time_start: null, time_end: null, temporal_state: 'UNKNOWN',
    },
  })),
  categories: [{ producer: 'aguayluz-pr', stream: 'entities', category: 'utility_asset', count: 9 }], precision_counts: { OBSERVED_POINT: 9 },
  coordinates_without_point_precision: {}, not_drawn: [], area_references: [], time_extent: null, undated: 9,
  store: { kind: 'bounded-sample', cap_per_stream: 400, streams: { entities: { sampled: 825, actual: 48224, closure_added: 425 } } },
};

test.describe('aoi comparison', () => {
  test('compares a study box with a control box as background, over a stated sample, and refuses overlap', async ({ page }) => {
    test.setTimeout(90000);
    await mockApi(page, { '/spatial/features': AOI_FEATURES });
    await mockMapProviders(page);
    await page.goto('/sources', { waitUntil: 'networkidle' });
    await (await openPrimaryNav(page)).getByRole('link', { name: 'GIS Workspace', exact: true }).click();
    await page.getByRole('button', { name: 'AOI comparison', exact: true }).click();
    await expect(page).toHaveURL(/\/gis\?view=aoi-comparison$/);
    await expect(page.getByTestId('aoi-map')).toHaveAttribute('data-map-ready', 'true', { timeout: 30000 });
    await expect(page.locator('[data-store-basis]')).toContainText('bounded sample (at most 400 records per stream): entities 825 of 48224');

    await page.getByLabel('Study AOI bounding box').fill('-66.6,18.1,-66.4,18.3');
    await page.getByLabel('Control 1 bounding box').fill('-66.5,18.1,-65.8,18.3');
    await page.getByRole('button', { name: 'Compare' }).click();
    await expect(page.getByRole('alert')).toContainText('overlaps the study AOI');

    await page.getByLabel('Control 1 bounding box').fill('-66.0,18.1,-65.8,18.3');
    await page.getByRole('button', { name: 'Compare' }).click();
    await expect(page.locator('[data-not-a-finding]')).toHaveText('BACKGROUND COMPARISON — not a finding');
    const row = page.locator('[data-comparison-row="aguayluz-pr|entities|utility_asset"]');
    await expect(row.locator('[data-study-count]')).toHaveText('6');
    await expect(row.locator('[data-control-count]')).toHaveText('3');
    await expect(row.locator('[data-ratio]')).toContainText(/^\d+\.\d{2} \(95% CI/);
    await expect(row.locator('[data-p]')).toHaveText(/^\d\.\d{3}$/);
    await expect(page.locator('[data-multiplicity]')).toContainText('not adjusted for multiple comparisons');
    await expect(page.locator('[data-aoi-summary]')).toContainText('spherical polygon area');

    const [receipt] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download receipt (JSON)' }).click()]);
    expect(receipt.suggestedFilename()).toBe('aoi-comparison.json');
    const { readFile } = await import('node:fs/promises');
    const body = JSON.parse(await readFile(await receipt.path(), 'utf8'));
    expect(body).toMatchObject({ contract: 'aoi-comparison-v1', certification: 'NOT_CERTIFIED', store: { sample: true } });
    expect(body.rows[0]).toMatchObject({ study_count: 6, control_count: 3 });
  });
});

test.describe('interpretive layers', () => {
  test('keeps documented and modelled geometry apart and reads a terrain profile with its datum and gaps', async ({ page }) => {
    test.setTimeout(90000);
    await mockApi(page, { '/spatial/features': SPATIAL_FEATURES });
    await mockMapProviders(page);
    await mockCudem(page);
    await mockSige(page);
    await page.goto('/sources', { waitUntil: 'networkidle' });
    await (await openPrimaryNav(page)).getByRole('link', { name: 'GIS Workspace', exact: true }).click();
    await page.getByRole('button', { name: 'Subsurface & interpretive', exact: true }).click();
    await expect(page).toHaveURL(/\/gis\?view=interpretive-layers$/);
    await expect(page.getByTestId('interpretive-map')).toHaveAttribute('data-map-ready', 'true', { timeout: 30000 });

    const modelled = page.locator('[data-group="modelled"]');
    await expect(modelled).toContainText('MODELLED — not observed geometry');
    await expect(modelled.locator('[data-modelled-count]')).toHaveText('0');
    await expect(modelled).toContainText('No producer exports a modelled or interpretive layer');
    await expect(page.locator('[data-hub-documented]')).toContainText('1 Hub-held documented record');

    const karst = page.locator('[data-layer="pr-sige-sumideros"]');
    await karst.getByRole('button', { name: 'Load Sumideros' }).click();
    await expect(karst.locator('[data-layer-provenance]')).toContainText(/1 feature .* snapshot SHA-256 [0-9a-f]{12}/);

    // West to east across the island and out to sea: CUDEM ends at -65.25, so the east is a gap, not zero.
    await page.getByLabel('Start (lat, lon)').fill('18.2, -66.5');
    await page.getByLabel('End (lat, lon)').fill('18.2, -64.0');
    await page.getByRole('button', { name: 'Draw profile' }).click();
    const stats = page.locator('[data-profile-stats]');
    await expect(stats).toContainText(/100 samples · [1-9]\d* with a CUDEM height · [1-9]\d* without/, { timeout: 30000 });
    await expect(page.locator('[data-profile-datum]')).toContainText('PRVD02');
    await expect(page.locator('svg[data-profile-chart] path')).toHaveAttribute('d', /^M/);
    await expect(page.locator('[data-profile-crossings]')).toContainText('Sumideros');
    await expect(page.locator('[data-profile-subsurface]')).toContainText('No subsurface model supplied');
    const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download CSV' }).click()]);
    expect(csv.suggestedFilename()).toBe('terrain-profile.csv');
  });
});

test.describe('digital twin', () => {
  test('is reachable from the GIS workspace, binds uniform-datum terrain and keeps panels in step', async ({ page }) => {
    // Cesium (lazy-loaded, software WebGL in CI) plus three other panels exceed the 30 s default.
    test.setTimeout(120000);
    await mockApi(page, { '/spatial/features': TWIN_FEATURES });
    await mockMapProviders(page);
    await mockCudem(page);
    await mockGeoid(page);
    await page.goto('/sources', { waitUntil: 'networkidle' });
    await (await openPrimaryNav(page)).getByRole('link', { name: 'GIS Workspace', exact: true }).click();
    await page.getByRole('button', { name: 'Digital Twin', exact: true }).click();
    await expect(page).toHaveURL(/\/gis\?view=digital-twin$/);

    const perspective = page.getByTestId('digital-twin-perspective');
    await expect(perspective).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
    await expect(perspective).toHaveAttribute('data-terrain', 'noaa-ncei-cudem-pr-ninth-m9525');
    await expect(perspective).toHaveAttribute('data-geoid', 'applied');
    await expect(page.getByTestId('digital-twin-ortho')).toHaveAttribute('data-map-ready', 'true', { timeout: 30000 });
    await expect(page.getByTestId('digital-twin-ortho')).toHaveAttribute('data-drawn-count', /^[1-9]/, { timeout: 30000 });
    await expect(page.locator('[data-dt-findings-status]')).toContainText('No finding carries geometry');
    await expect(page.locator('[data-dt-live-status]')).toContainText('No producer declares a live cadence');
    await expect(page.locator('[data-dt-terrain-status]')).toContainText('bound (uniform vertical datum)');
    await expect(page.locator('[data-dt-geoid]')).toContainText('GEOID18 applied');

    await page.locator('[data-dt-record="evo:entities:ent_m"]').click();
    await expect(page.locator('[data-dt-elevation]')).toContainText(/m PRVD02 · CUDEM m9525/, { timeout: 30000 });
    // The ellipsoidal height is H + N from the geoid grid read from the CDN (N = -40 m in the mock), with its own datum.
    await expect(page.locator('[data-dt-ellipsoidal]')).toContainText(/Geoid N -40\.0 m \(GEOID18\) → [\d.]+ m NAD83\(2011\) ellipsoidal · H \+ N/);
    await expect(page.locator('[data-dt-terrain-tiles]')).toContainText('ncei19_', { timeout: 30000 });

    await page.getByRole('slider', { name: 'Time' }).fill(String(Date.parse('2005-01-01T00:00:00Z')));
    await expect(page.locator('[data-dt-counts]')).toContainText('2 shown · 1 outside the time window · 1 undated');

    await page.getByRole('button', { name: 'Maximize Perspective' }).click();
    await expect(page).toHaveURL(/\/gis\?view=digital-twin&panel=perspective$/);
    await expect(page.locator('[data-dt-panel="ortho"]')).toBeHidden();
    await page.getByRole('button', { name: 'Restore Perspective' }).click();
    await expect(page.locator('[data-dt-panel="ortho"]')).toBeVisible();

    const [geojson] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export GeoJSON' }).click()]);
    expect(geojson.suggestedFilename()).toBe('digital-twin.geojson');
    const [usd] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export USD' }).click()]);
    expect(usd.suggestedFilename()).toBe('digital-twin.usda');
  });
});

// The frozen reference values (JPL Horizons) and real NOAA SWPC payloads the Sky tests are held to.
const readJson = (relative) => JSON.parse(readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8'));
const SKY_REFERENCE = readJson('../../src/sky/referenceEphemerides.json');
const SWPC_SAMPLES = readJson('../../src/sky/fixtures/swpc-samples.json');
const SATELLITE_ELEMENTS = readJson('../../src/sky/fixtures/satellite-elements.json');
const SATELLITE_REFERENCE = readJson('../../src/sky/fixtures/satelliteReference.json');
const AIRCRAFT_REFERENCE = readJson('../../src/sky/exclusion/fixtures/aircraftReference.json');

// NOAA SWPC answers cross-origin reads; the sandbox browser cannot reach it, so the real payloads frozen in the
// fixture are served with the same CORS header.
async function mockSwpc(page, { failSolarWind = false } = {}) {
  await page.route('https://services.swpc.noaa.gov/**', (route) => {
    const url = route.request().url();
    const headers = { 'Access-Control-Allow-Origin': '*' };
    if (url.endsWith('noaa-planetary-k-index.json')) return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(SWPC_SAMPLES.kp.payload) });
    if (url.endsWith('solar-wind-speed.json')) {
      if (failSolarWind) return route.fulfill({ status: 503, contentType: 'text/plain', headers, body: 'down' });
      return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(SWPC_SAMPLES.solar_wind_speed.payload) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(SWPC_SAMPLES.mag_field.payload) });
  });
}

// CelesTrak answers cross-origin reads too; the sandbox browser cannot reach it either. All three objects are answered
// with the real element sets frozen in the fixture.
async function mockCelesTrak(page, { failHubble = false, requests = [] } = {}) {
  await page.route('https://celestrak.org/**', (route) => {
    const url = new URL(route.request().url());
    requests.push(url.toString());
    const headers = { 'Access-Control-Allow-Origin': '*' };
    const id = url.searchParams.get('CATNR');
    if (id === '20580' && failHubble) return route.fulfill({ status: 503, contentType: 'text/plain', headers, body: 'down' });
    const payload = { 25544: SATELLITE_ELEMENTS.items.ISS.payload, 20580: SATELLITE_ELEMENTS.items.HST.payload, 48274: SATELLITE_ELEMENTS.items.CSS.payload }[id];
    return route.fulfill({ status: payload ? 200 : 404, contentType: 'application/json', headers, body: JSON.stringify(payload ?? []) });
  });
}

test.describe('sky workspace', () => {
  test('is reachable from Skywatcher, reads the sky where Horizons puts it, keeps its state in the link, and says when a product is down', async ({ page }) => {
    test.setTimeout(90000);
    await page.clock.install({ time: new Date('2026-10-18T20:55:00Z') });
    await mockApi(page);
    await mockSwpc(page, { failSolarWind: true });
    await mockCelesTrak(page);
    await page.goto('/sources', { waitUntil: 'networkidle' });
    await (await openPrimaryNav(page)).getByRole('link', { name: 'Skywatcher-PR', exact: true }).click();
    await page.getByRole('tab', { name: 'Sky', exact: true }).click();
    await expect(page).toHaveURL(/\/skywatcher\?view=sky/);
    await expect(page.locator('[data-sky-default-observer]')).toContainText('does not ask your browser for your location');

    // A fixed instant, so the readout can be held to the frozen Horizons value for it.
    await page.getByLabel('Time (UTC)').fill('2026-10-16T00:30:00Z');
    await page.getByRole('button', { name: 'Set time' }).click();
    await expect(page.locator('[data-sky-time]')).toContainText('2026-10-16T00:30:00Z');
    const horizons = SKY_REFERENCE.horizons.cases.find((c) => c.body === 'Sun' && c.observer === 'San Juan' && c.time === '2026-10-16T00:30:00Z');
    const shown = horizons.airless.alt > -1 ? horizons.refracted.alt : horizons.airless.alt;
    const altitude = Number.parseFloat((await page.locator('[data-sky-sun] [data-testid="altitude"]').innerText()).replace('−', '-'));
    expect(Math.abs(altitude - shown)).toBeLessThan(0.06);
    await expect(page.locator('[data-sky-daylight]')).toContainText(/twilight|Night/);
    await expect(page.locator('[data-sky-conventions]')).toContainText('astronomy-engine 2.1.19');

    // Every one of the seven bodies is drawn or named as below the horizon.
    await expect(page.locator('svg[data-sky-chart]')).toBeVisible();
    const drawn = await page.locator('[data-sky-glyph]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-sky-glyph')));
    const below = await page.locator('[data-sky-below]').innerText();
    for (const body of ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn']) expect(drawn.includes(body) || below.includes(body), body).toBe(true);

    // Space weather: the products that answered are shown with their state; the one that failed is unavailable, not zero.
    const kp = page.locator('[data-sw="kp"]');
    await expect(kp.locator('[data-testid="sw-value"]')).toHaveText('1.67');
    await expect(kp.locator('[data-testid="sw-state"]')).toHaveText('LIVE');
    await expect(page.locator('[data-sw="imf-bz"] [data-testid="sw-value"]')).toHaveText('3');
    const wind = page.locator('[data-sw="solar-wind-speed"]');
    await expect(wind.locator('[data-testid="sw-state"]')).toHaveText('FAILED');
    await expect(wind).toContainText('Unavailable: HTTP 503');
    await expect(wind.locator('[data-testid="sw-value"]')).toHaveCount(0);
    await expect(page.locator('[data-sw-note]')).toContainText('not tied to the time above');

    // The time and the observer live in the link.
    await page.getByRole('button', { name: 'Forward 1 hour' }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get('t')).toBe('2026-10-16T01:30:00Z');
    await page.getByLabel('Latitude (°N)').fill('-33.4489');
    await page.getByLabel('Longitude (°E)').fill('-70.6693');
    await page.getByLabel('Elevation (m)').fill('520');
    await page.getByLabel('UTC offset (hours)').fill('-3');
    await page.getByRole('button', { name: 'Apply observer' }).click();
    await expect(page.locator('[data-sky-default-observer]')).toHaveCount(0);
    const link = new URL(page.url());
    expect(link.searchParams.get('view')).toBe('sky');
    expect(link.searchParams.get('lat')).toBe('-33.4489');
    expect(link.searchParams.get('tz')).toBe('-3');
    const before = await page.locator('[data-sky-sun] [data-testid="altitude"]').innerText();
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('[data-sky-time]')).toContainText('2026-10-16T01:30:00Z');
    await expect(page.locator('[data-sky-sun] [data-testid="altitude"]')).toHaveText(before);
  });

  test('shows the satellites for the observer, holds the station to the independent reference, draws a pass track, and names an object whose elements did not load', async ({ page }) => {
    test.setTimeout(90000);
    const celestrak = [];
    const loaded = [];
    page.on('request', (request) => loaded.push(request.url()));
    await page.clock.install({ time: new Date('2026-11-03T18:10:00Z') });
    await mockApi(page);
    await mockSwpc(page);
    await mockCelesTrak(page, { failHubble: true, requests: celestrak });
    await page.goto('/skywatcher?view=sky&t=2026-11-03T18:10:00Z', { waitUntil: 'networkidle' });

    const iss = page.locator('[data-sat="ISS"]');
    await expect(iss.locator('[data-testid="sat-state"]')).toHaveText('LOADED');
    await expect(iss.locator('[data-testid="sat-identity"]')).toContainText('ISS (ZARYA)');
    await expect(iss.locator('[data-testid="sat-confidence"]')).toContainText('Normal confidence');
    await expect(page.locator('[data-sat-note]')).toContainText('not all satellites');
    await expect(page.locator('[data-sat-note]')).toContainText('brightness is not estimated');

    // One request per object, each for its own catalogue number, and no WebAssembly module is loaded.
    expect(celestrak.map((url) => new URL(url).searchParams.get('CATNR')).sort()).toEqual(['20580', '25544', '48274']);
    expect(loaded.filter((url) => /\.wasm(\?|$)/.test(url))).toEqual([]);

    // The passes in the next 24 hours, held to the independent Skyfield reference.
    const reference = SATELLITE_REFERENCE.satellites.ISS.observers['San Juan'].passes.filter((pass) => Date.parse(pass.aos) < Date.parse('2026-11-04T18:10:00Z') && Date.parse(pass.los) > Date.parse('2026-11-03T18:10:00Z'));
    const rows = iss.locator('[data-sat-pass]');
    await expect(rows).toHaveCount(reference.length);
    const secondOfDay = (text) => { const [h, m, s] = /(\d{2}):(\d{2}):(\d{2})/.exec(text).slice(1).map(Number); return h * 3600 + m * 60 + s; };
    for (let index = 0; index < reference.length; index += 1) {
      const cells = await rows.nth(index).locator('td').allInnerTexts();
      const utc = /\((\d{2}:\d{2}:\d{2}) UTC\)/.exec(cells[0])[1];
      expect(Math.abs(secondOfDay(utc) - secondOfDay(reference[index].aos.slice(11, 19)))).toBeLessThanOrEqual(2);
      const peak = Number.parseFloat(await rows.nth(index).locator('[data-testid="sat-max-elevation"]').innerText());
      expect(Math.abs(peak - reference[index].max_elevation)).toBeLessThan(0.08);
    }
    await expect(rows.nth(0).locator('[data-testid="sat-visibility"]')).toContainText('in the Earth\'s shadow for the whole pass');
    await expect(rows.nth(2).locator('[data-testid="sat-visibility"]')).toContainText('Visible-pass candidate (geometry only; brightness not estimated)');
    await expect(rows.nth(3).locator('[data-testid="sat-visibility"]')).toContainText('The sky is too bright');

    // A pass track appears on the chart and goes away again.
    await expect(page.locator('[data-sky-track]')).toHaveCount(0);
    await rows.nth(2).getByRole('button', { name: /^Show track: ISS/ }).click();
    await expect(page.locator('[data-sky-track="ISS"] path')).toBeVisible();
    await expect(page.locator('[data-sky-track-key]')).toContainText('Hollow dot: rise. Filled dot: set.');
    await rows.nth(2).getByRole('button', { name: /^Hide track: ISS/ }).click();
    await expect(page.locator('[data-sky-track]')).toHaveCount(0);

    // Hubble's elements did not load: it is listed as failed with the reason, and nothing is placed for it.
    const hubble = page.locator('[data-sat="HST"]');
    await expect(hubble.locator('[data-testid="sat-state"]')).toHaveText('FAILED');
    await expect(hubble.locator('[data-testid="sat-error"]')).toContainText('Unavailable: CelesTrak answered HTTP 503');
    await expect(hubble.locator('[data-testid="sat-position"]')).toHaveCount(0);
    await expect(page.locator('[data-sky-glyph="HST"]')).toHaveCount(0);
    await expect(page.locator('[data-sat-summary]')).toContainText('2 of 3 element sets loaded');
    await expect(page.locator('[data-sat="CSS"] [data-testid="sat-state"]')).toHaveText('LOADED');

    // A reload inside a minute of the last read is refused, in words, and asks CelesTrak nothing.
    await page.getByRole('button', { name: 'Reload satellite elements' }).click();
    await expect(page.locator('[data-sat-reload-note]')).toContainText('CelesTrak limits how often it can be asked');
    expect(celestrak).toHaveLength(3);
  });

  test('rules out the ordinary: lists the station for a sight line aimed at it, refuses tracks with no declaration, compares a supplied track, and downloads a receipt that sends nothing', async ({ page }) => {
    test.setTimeout(120000);
    const requests = [];
    page.on('request', (request) => requests.push({ url: request.url(), method: request.method() }));
    await page.clock.install({ time: new Date('2026-11-04T09:00:00Z') });
    await mockApi(page);
    await mockSwpc(page);
    await mockCelesTrak(page);
    const lit = SATELLITE_REFERENCE.satellites.ISS.observers['San Juan'].looks.find((look) => look.sunlit && look.elevation > 20);
    await page.goto('/skywatcher?view=sky&t=2026-11-04T09:30:42Z', { waitUntil: 'networkidle' });
    const panel = page.locator('[data-sky-exclusion]');
    await expect(panel).toBeVisible();
    await expect(panel.locator('[data-exclusion-note]')).toContainText('Absence of an identified ordinary explanation is not evidence of an extraordinary one.');
    await expect(panel.locator('[data-exclusion-satellites]')).toContainText('3 of 3 element sets loaded above');

    // An empty form is refused, in words, at the field that decides the answer.
    const run = panel.getByRole('button', { name: 'Check against ordinary explanations' });
    await run.click();
    await expect(panel.getByText(/The time \(UTC\) is required/)).toBeVisible();
    await expect(panel.getByLabel('Reported at (UTC)')).toBeFocused();
    await expect(panel.locator('[data-testid="conclusion-headline"]')).toHaveCount(0);

    // A sight line aimed at the station, from the observer and time above.
    await panel.getByRole('button', { name: 'Start from the observer and time above' }).click();
    await expect(panel.getByLabel('Reported at (UTC)')).toHaveValue('2026-11-04T09:30:42Z');
    await panel.getByLabel(/Uncertainty in that time/).fill('5');
    await panel.getByLabel('Sight line azimuth (°)').fill(String(lit.azimuth));
    await panel.getByLabel('Sight line elevation (°)').fill(String(lit.elevation));
    await panel.getByLabel('Azimuth reference').selectOption('TRUE');
    await panel.getByLabel(/Tolerance/).fill('1.5');
    await run.click();
    await expect(panel.locator('[data-testid="conclusion-headline"]')).toHaveText(/^\d+ ORDINARY CANDIDATES? LISTED$/);
    await expect(panel.locator('[data-testid="certification"]')).toHaveText('NOT_CERTIFIED');
    const iss = panel.locator('[data-testid="candidates"] [data-candidate="International Space Station"]');
    await expect(iss).toHaveCount(1);
    await expect(iss.locator('[data-testid="candidate-basis"]')).toHaveText('MODELLED');
    await expect(iss).toContainText('Lit by the Sun and the sky is dark: a visible-pass candidate (geometry only)');
    await expect(panel.locator('[data-testid="conclusion-text"]')).toContainText('Each is a geometric coincidence, not an identification');
    await expect(panel.locator('[data-exclusion-chart] svg')).toBeVisible();
    await expect(panel.locator('[data-exclusion-chart] [data-exclusion-sightline="cone"] [data-exclusion-outline="start"]')).toBeVisible();
    await expect(panel.locator('[data-exclusion-chart] [data-exclusion-sightline="cone"] [data-exclusion-centre]')).toBeVisible();
    await expect(panel.locator('[data-exclusion-object][data-candidate="true"]')).not.toHaveCount(0);
    await expect(panel.locator('[data-exclusion-not-checked]')).toContainText('No aircraft tracks were supplied.');
    await expect(panel.locator('[data-exclusion-not-checked]')).toContainText('The terrain option was not turned on.');

    // A tracks file with no declaration is refused by name; with one, it is compared, and a window it has no data for says so.
    const csv = ['time,lat,lon,altitude,id', ...Object.values(AIRCRAFT_REFERENCE.tracks).flatMap((track) => track.rows.map((r) => `${r.time},${r.lat},${r.lon},${r.altitude_m},${track.id}`))].join('\n');
    await panel.getByLabel('Tracks file').setInputFiles({ name: 'tracks.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await expect(panel.locator('[data-exclusion-file]')).toContainText('tracks.csv');
    await run.click();
    await expect(panel.getByText(/Say where the tracks came from/)).toBeVisible();
    await expect(panel.getByLabel('Where the tracks came from')).toBeFocused();
    await panel.getByLabel('Where the tracks came from').fill('synthetic tracks of the reference fixture');
    await panel.getByLabel('Altitude reference').selectOption('ELLIPSOID');
    await panel.getByLabel('Altitude unit').selectOption('m');
    await run.click();
    const quality = panel.locator('[data-testid="track-quality"]');
    await expect(quality).toBeVisible();
    await expect(quality.locator('[data-track="A"]')).toContainText('Not compared:');
    await expect(quality.locator('[data-track="A"]')).toContainText('No data is not the same as no aircraft');

    // The same tracks, a sight line on aircraft A at 12:02:04: it is listed as a candidate with the basis it rests on.
    const pass = AIRCRAFT_REFERENCE.scenarios.find((scenario) => scenario.name === 'A pass through the sight line');
    await panel.getByLabel('Reported at (UTC)').fill(pass.time);
    await panel.getByLabel(/Uncertainty in that time/).fill('10');
    await panel.getByLabel('Sight line azimuth (°)').fill(String(pass.azimuth));
    await panel.getByLabel('Sight line elevation (°)').fill(String(pass.elevation));
    await panel.getByLabel(/Tolerance/).fill(String(pass.tolerance_deg));
    await panel.getByLabel(/Height above the WGS84 ellipsoid/).fill(String(AIRCRAFT_REFERENCE.observer.height));
    await panel.getByLabel(/Observer latitude/).fill(String(AIRCRAFT_REFERENCE.observer.lat));
    await panel.getByLabel(/Observer longitude/).fill(String(AIRCRAFT_REFERENCE.observer.lon));
    await run.click();
    const trackA = panel.locator('[data-testid="candidates"] [data-candidate="A"]');
    await expect(trackA).toHaveCount(1);
    await expect(trackA.locator('[data-testid="candidate-basis"]')).toHaveText(/OBSERVED|INTERPOLATED/);
    await expect(trackA).toContainText('not evidence of intent');
    await expect(quality.locator('[data-track="B"]')).toContainText('gapped');

    // The receipt downloads under its own name, says what it is, and its digest is the one on the page.
    const [download] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Download the receipt (JSON)' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^sky-exclusion-20261104T120204Z-[0-9a-f]{12}\.json$/);
    const receipt = JSON.parse(readFileSync(await download.path(), 'utf8'));
    expect(receipt).toMatchObject({ contract: 'sky-exclusion-v1', certification: { status: 'NOT_CERTIFIED' } });
    expect(receipt.candidates.map((candidate) => candidate.id)).toContain('A');
    expect(receipt.blindSpots.length).toBe(8);
    expect(JSON.stringify(receipt)).not.toMatch(/anomal|UFO|UAP|extraterrestrial|unexplained/i);
    await expect(panel.locator('[data-testid="digest"]')).toHaveText(receipt.contentDigest);
    expect(download.suggestedFilename()).toContain(receipt.contentDigest.slice(0, 12));

    // Nothing typed or loaded here left the browser: the only requests are the app's own, and SWPC and CelesTrak reads, and none carries the file.
    // Hosts are compared exactly, not by pattern: a pattern such as /celestrak.org/ would also accept https://evil.example/celestrak.org.
    const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
    const READ_HOSTS = new Set(['services.swpc.noaa.gov', 'celestrak.org']);
    const hostOf = (url) => new URL(url).hostname;
    const outside = requests.filter((r) => !LOCAL_HOSTS.has(hostOf(r.url)));
    expect(outside.length).toBeGreaterThan(0);
    expect(outside.filter((r) => r.method !== 'GET' || !READ_HOSTS.has(hostOf(r.url)))).toEqual([]);
    expect(requests.filter((r) => r.method !== 'GET' && !new URL(r.url).pathname.startsWith('/api/'))).toEqual([]);
    expect(requests.filter((r) => /tracks\.csv|sky-exclusion/.test(r.url))).toEqual([]);
  });

  test('checks a line of sight over terrain: refuses a form with a gap, says CLEAR and OBSTRUCTED with the ground it read, refuses terrain it cannot read, and downloads a record that sends nothing', async ({ page }) => {
    test.setTimeout(120000);
    const requests = [];
    page.on('request', (request) => requests.push({ url: request.url(), method: request.method() }));
    await page.clock.install({ time: new Date('2026-11-04T09:00:00Z') });
    await mockApi(page);
    await mockSwpc(page);
    await mockCelesTrak(page);
    await mockCudem(page);
    await page.goto('/skywatcher?view=sky&t=2026-11-04T09:30:42Z', { waitUntil: 'networkidle' });
    const panel = page.locator('[data-sky-los]');
    await expect(panel).toBeVisible();
    await expect(panel.locator('[data-los-note]')).toContainText('CLEAR here is not the same as visible');
    await expect(panel.locator('[data-los-note]')).toContainText('Nothing you type here is stored, sent anywhere or made a case');

    // An empty form is refused at the first field that decides the answer, in words, and gives no verdict.
    const check = panel.getByRole('button', { name: 'Check the line' });
    await check.click();
    await expect(panel.getByText('The first place\'s latitude is required.')).toBeVisible();
    await expect(panel.getByLabel('First place: latitude (° north)')).toBeFocused();
    await expect(panel.locator('[data-testid="los-state"]')).toHaveCount(0);

    // The first place from the observer above; its height is not copied, so the form still refuses until it is said what it is measured from.
    await panel.getByRole('button', { name: 'Start the first place from the observer above' }).click();
    await expect(panel.getByLabel('First place: latitude (° north)')).not.toHaveValue('');
    await expect(panel.getByLabel('First place: height (m)')).toHaveValue('');
    await panel.getByLabel('First place: latitude (° north)').fill('18.4663');
    await panel.getByLabel('First place: longitude (° east)').fill('-66.1057');
    await panel.getByLabel('First place: height (m)').fill('10');
    await check.click();
    await expect(panel.getByText(/Say whether the first place's height is above the ground/)).toBeVisible();
    await panel.getByLabel('First place: height measured from').selectOption('AGL');
    await panel.getByLabel('Second place: latitude (° north)').fill('18.4663');
    await panel.getByLabel('Second place: longitude (° east)').fill('-65.9873');
    await panel.getByLabel('Second place: height (m)').fill('10');
    await panel.getByLabel('Second place: height measured from').selectOption('AGL');

    // About 12 km over level ground at 10 m: the Earth's curve leaves the line clear.
    await check.click();
    await expect(panel.locator('[data-testid="los-state"]')).toHaveText('CLEAR', { timeout: 30000 });
    await expect(panel.locator('[data-testid="los-headline"]')).toContainText('not the same as visible');
    await expect(panel.locator('[data-testid="los-places"]')).toContainText('above the ground, which is');
    await expect(panel.locator('[data-los-chart] svg')).toBeVisible();
    await expect(panel.locator('[data-los-blocked]')).toHaveCount(0);
    await expect(panel.locator('[data-los-table] summary')).toContainText('samples');
    await expect(panel.locator('[data-testid="los-terrain"]')).toContainText('PRVD02');

    // About 30 km over the same ground: past the sum of the two horizons, the curve rises into the line.
    await panel.getByLabel('Second place: longitude (° east)').fill('-65.8227');
    await check.click();
    await expect(panel.locator('[data-testid="los-state"]')).toHaveText('OBSTRUCTED', { timeout: 30000 });
    await expect(panel.locator('[data-testid="los-headline"]')).toContainText('The ground rises into the line');
    await expect(panel.locator('[data-los-blocked]')).toBeVisible();
    await panel.screenshot({ path: process.env.LOS_SCREENSHOT ?? 'test-results/los-panel.png' });

    // A place beyond CUDEM is a refusal with the reason, never a verdict.
    await panel.getByLabel('Second place: longitude (° east)').fill('-65.2');
    await check.click();
    await expect(panel.getByRole('alert')).toContainText('The terrain could not be read');
    await expect(panel.getByRole('alert')).toContainText('outside the CUDEM coverage');
    await expect(panel.locator('[data-testid="los-state"]')).toHaveCount(0);

    // The record downloads under its own name, says what it is, and its digest is the one on the page.
    await panel.getByLabel('Second place: longitude (° east)').fill('-65.9873');
    await check.click();
    await expect(panel.locator('[data-testid="los-state"]')).toHaveText('CLEAR', { timeout: 30000 });
    const [download] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Download the record (JSON)' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^sky-line-of-sight-\d{8}T\d{6}Z-[0-9a-f]{12}\.json$/);
    const record = JSON.parse(readFileSync(await download.path(), 'utf8'));
    expect(record).toMatchObject({ contract: 'sky-line-of-sight-record-v1', certification: { status: 'NOT_CERTIFIED' }, result: { state: 'CLEAR' } });
    expect(record.terrain.datum).toMatch(/PRVD02/);
    expect(JSON.stringify(record)).not.toMatch(/anomal|UFO|UAP|extraterrestrial|unexplained/i);
    await expect(panel.locator('[data-testid="los-digest"]')).toHaveText(record.contentDigest);

    // Nothing typed here left the browser: the only requests beyond the app's own are reads of NOAA's tiles and the other Sky products, none carrying the form.
    const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
    const READ_HOSTS = new Set(['services.swpc.noaa.gov', 'celestrak.org', 'noaa-nos-coastal-lidar-pds.s3.amazonaws.com']);
    const hostOf = (url) => new URL(url).hostname;
    const outside = requests.filter((r) => !LOCAL_HOSTS.has(hostOf(r.url)));
    expect(outside.some((r) => hostOf(r.url) === 'noaa-nos-coastal-lidar-pds.s3.amazonaws.com')).toBe(true);
    expect(outside.filter((r) => r.method !== 'GET' || !READ_HOSTS.has(hostOf(r.url)))).toEqual([]);
    expect(requests.filter((r) => r.method !== 'GET' && !new URL(r.url).pathname.startsWith('/api/'))).toEqual([]);
    expect(requests.filter((r) => /18\.4663|65\.9873|sky-line-of-sight/.test(r.url))).toEqual([]);
  });

  test('puts other sources on one timeline with the reported window: refuses an offset with no basis, shows coverage, a declared gap and the tracks file, and downloads a receipt with the alignment that sends nothing', async ({ page }) => {
    test.setTimeout(120000);
    const requests = [];
    page.on('request', (request) => requests.push({ url: request.url(), method: request.method() }));
    await page.clock.install({ time: new Date('2026-11-04T09:00:00Z') });
    await mockApi(page);
    await mockSwpc(page);
    await mockCelesTrak(page);
    await page.goto('/skywatcher?view=sky&t=2026-11-04T09:30:42Z', { waitUntil: 'networkidle' });
    const panel = page.locator('[data-sky-exclusion]');
    await expect(panel).toBeVisible();
    await expect(panel.locator('[data-exclusion-sources]')).toContainText('You type or paste the times: no video, image or sensor file is read');

    // The sight line of the reference scenario in which aircraft A passes through it, reported with ±10 s.
    const pass = AIRCRAFT_REFERENCE.scenarios.find((scenario) => scenario.name === 'A pass through the sight line');
    const at = (seconds) => new Date(Date.parse(pass.time) + seconds * 1000).toISOString();
    await panel.getByLabel('Reported at (UTC)').fill(pass.time);
    await panel.getByLabel(/Uncertainty in that time/).fill('10');
    await panel.getByLabel(/Observer latitude/).fill(String(AIRCRAFT_REFERENCE.observer.lat));
    await panel.getByLabel(/Observer longitude/).fill(String(AIRCRAFT_REFERENCE.observer.lon));
    await panel.getByLabel(/Height above the WGS84 ellipsoid/).fill(String(AIRCRAFT_REFERENCE.observer.height));
    await panel.getByLabel('Sight line azimuth (°)').fill(String(pass.azimuth));
    await panel.getByLabel('Sight line elevation (°)').fill(String(pass.elevation));
    await panel.getByLabel('Azimuth reference').selectOption('TRUE');
    await panel.getByLabel(/Tolerance/).fill(String(pass.tolerance_deg));

    // A camera whose clock is 100 s behind: the offset is declared and must say how it is known, or nothing runs.
    await panel.getByRole('button', { name: 'Add a source' }).click();
    const camera = panel.locator('[data-exclusion-source="0"]');
    await camera.getByLabel('Name').fill('Roof camera');
    await camera.getByLabel('What it is').selectOption('camera_frame');
    await camera.getByLabel(/Clock offset/).fill('100');
    await camera.getByLabel(/Times \(UTC, one per line\)/).fill([at(-300), at(-100), at(-95), at(-60)].join('\n'));
    await camera.getByLabel(/Declared gaps/).fill(`${at(15)}, ${at(30)}, recording paused`);
    const run = panel.getByRole('button', { name: 'Check against ordinary explanations' });
    await run.click();
    await expect(panel.getByText(/a clock offset needs its basis/)).toBeVisible();
    await expect(camera.getByLabel(/How the offset is known/)).toBeFocused();
    await expect(panel.locator('[data-exclusion-alignment]')).toHaveCount(0);

    // With the basis, the frames are moved by it, two of the four fall in the window, and the gap is listed with its reason.
    await camera.getByLabel(/How the offset is known/).fill('camera showed 11:58:20 when the phone showed 12:00:00');
    await run.click();
    const alignment = panel.locator('[data-exclusion-alignment]');
    await expect(alignment.locator('svg[data-alignment-timeline]')).toBeVisible();
    await expect(alignment.locator('[data-alignment-window]')).toBeVisible();
    await expect(alignment.locator('[data-alignment-row="Roof camera"]')).toBeVisible();
    await expect(alignment.locator('[data-alignment-gap]')).toHaveCount(1);
    const coverage = alignment.locator('[data-testid="alignment-coverage"] [data-alignment-source="Roof camera"]');
    await expect(coverage).toContainText('Has reports in the window');
    await expect(coverage.locator('td').first()).toHaveText('2');
    await expect(alignment.locator('[data-testid="alignment-gaps"]')).toContainText('recording paused');
    await expect(alignment.locator('[data-testid="alignment-sources"]')).toContainText('100 s, declared: camera showed 11:58:20 when the phone showed 12:00:00');
    // On a narrow screen the chart scrolls inside its own region and opens on the reported window: the band is in view without scrolling.
    const region = alignment.getByRole('region', { name: 'Timeline of the sources' });
    const bandBox = await alignment.locator('[data-alignment-window]').boundingBox();
    const regionBox = await region.boundingBox();
    expect(bandBox.x).toBeGreaterThanOrEqual(regionBox.x - 1);
    expect(bandBox.x + bandBox.width).toBeLessThanOrEqual(regionBox.x + regionBox.width + 1);

    // The tracks file joins the same timeline, and the check on it is the same one as without the camera.
    const csv = ['time,lat,lon,altitude,id', ...Object.values(AIRCRAFT_REFERENCE.tracks).flatMap((track) => track.rows.map((r) => `${r.time},${r.lat},${r.lon},${r.altitude_m},${track.id}`))].join('\n');
    await panel.getByLabel('Tracks file').setInputFiles({ name: 'tracks.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await expect(panel.locator('[data-exclusion-file]')).toContainText('tracks.csv');
    await panel.getByLabel('Where the tracks came from').fill('synthetic tracks of the reference fixture');
    await panel.getByLabel('Altitude reference').selectOption('ELLIPSOID');
    await panel.getByLabel('Altitude unit').selectOption('m');
    await run.click();
    await expect(alignment.locator('[data-alignment-row="Tracks file"]')).toBeVisible();
    await expect(alignment.locator('[data-alignment-row="Roof camera"]')).toBeVisible();
    await expect(panel.locator('[data-testid="candidates"] [data-candidate="A"]')).toHaveCount(1);

    // The page does not scroll sideways for it, at this width.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

    // The receipt carries the alignment, still says it is not certified, and its digest is the one on the page.
    const [download] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Download the receipt (JSON)' }).click()]);
    const receipt = JSON.parse(readFileSync(await download.path(), 'utf8'));
    expect(receipt).toMatchObject({ contract: 'sky-exclusion-v1', certification: { status: 'NOT_CERTIFIED' } });
    expect(receipt.alignment).toMatchObject({ contract: 'sky-clock-alignment-v1', counts: { sources: 2, gaps: 1 } });
    expect(receipt.alignment.sources.map((s) => s.sourceId).sort()).toEqual(['Roof camera', 'Tracks file']);
    expect(receipt.alignment.coverage.find((c) => c.sourceId === 'Roof camera')).toMatchObject({ eventsInWindow: 2, state: 'HAS_EVENTS' });
    expect(receipt.alignment.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(receipt.blindSpots.length).toBe(8);
    expect(JSON.stringify(receipt)).not.toMatch(/anomal|UFO|UAP|extraterrestrial|unexplained/i);
    await expect(panel.locator('[data-testid="digest"]')).toHaveText(receipt.contentDigest);

    // Nothing typed here left the browser.
    const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
    const READ_HOSTS = new Set(['services.swpc.noaa.gov', 'celestrak.org']);
    const hostOf = (url) => new URL(url).hostname;
    const outside = requests.filter((r) => !LOCAL_HOSTS.has(hostOf(r.url)));
    expect(outside.filter((r) => r.method !== 'GET' || !READ_HOSTS.has(hostOf(r.url)))).toEqual([]);
    expect(requests.filter((r) => r.method !== 'GET' && !new URL(r.url).pathname.startsWith('/api/'))).toEqual([]);
    expect(requests.filter((r) => /Roof(%20|\+| )camera|recording(%20|\+| )paused|tracks\.csv/.test(r.url))).toEqual([]);
  });

  // The rule-out result for the reference scenario in which aircraft A passes through the sight line, reported three seconds AFTER the moment the
  // sight line is aimed at it: so A's closest approach (12:02:04) is inside the ±10 s window but is not the reported time (12:02:07).
  async function openScrubResult(page, { reducedMotion = false, tracksFile = null } = {}) {
    const requests = [];
    page.on('request', (request) => requests.push({ url: request.url(), method: request.method() }));
    // the repo's config asks for reduced motion in every test, so each case says which it wants: the one with Play needs it off
    await page.emulateMedia({ reducedMotion: reducedMotion ? 'reduce' : 'no-preference' });
    await page.clock.install({ time: new Date('2026-11-04T09:00:00Z') });
    await mockApi(page);
    await mockSwpc(page);
    await mockCelesTrak(page);
    await page.goto('/skywatcher?view=sky&t=2026-11-04T09:30:42Z', { waitUntil: 'networkidle' });
    const panel = page.locator('[data-sky-exclusion]');
    await expect(panel).toBeVisible();
    const pass = AIRCRAFT_REFERENCE.scenarios.find((scenario) => scenario.name === 'A pass through the sight line');
    const reported = new Date(Date.parse(pass.time) + 3000).toISOString();
    await panel.getByLabel('Reported at (UTC)').fill(reported);
    await panel.getByLabel(/Uncertainty in that time/).fill('10');
    await panel.getByLabel(/Observer latitude/).fill(String(AIRCRAFT_REFERENCE.observer.lat));
    await panel.getByLabel(/Observer longitude/).fill(String(AIRCRAFT_REFERENCE.observer.lon));
    await panel.getByLabel(/Height above the WGS84 ellipsoid/).fill(String(AIRCRAFT_REFERENCE.observer.height));
    await panel.getByLabel('Sight line azimuth (°)').fill(String(pass.azimuth));
    await panel.getByLabel('Sight line elevation (°)').fill(String(pass.elevation));
    await panel.getByLabel('Azimuth reference').selectOption('TRUE');
    await panel.getByLabel(/Tolerance/).fill(String(pass.tolerance_deg));
    // the plain layout of the reference tracks unless the case brings its own file (name, text, and the unit its altitude is declared in)
    const csv = tracksFile?.csv ?? ['time,lat,lon,altitude,id', ...Object.values(AIRCRAFT_REFERENCE.tracks).flatMap((track) => track.rows.map((r) => `${r.time},${r.lat},${r.lon},${r.altitude_m},${track.id}`))].join('\n');
    const fileName = tracksFile?.name ?? 'tracks.csv';
    await panel.getByLabel('Tracks file').setInputFiles({ name: fileName, mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await expect(panel.locator('[data-exclusion-file]')).toContainText(fileName);
    await panel.getByLabel('Where the tracks came from').fill('synthetic tracks of the reference fixture');
    await panel.getByLabel('Altitude reference').selectOption('ELLIPSOID');
    await panel.getByLabel('Altitude unit').selectOption(tracksFile?.unit ?? 'm');
    await panel.getByRole('button', { name: 'Check against ordinary explanations' }).click();
    await expect(panel.locator('[data-testid="conclusion-headline"]')).toBeVisible();
    return { panel, requests, reported };
  }

  // The same rows of aircraft A, written as a provider playback export (SYNTHETIC: invented callsign, altitude in feet, the epoch seconds of each UTC) and
  // as a plain file that carries the same callsign, so the two can be compared on what they say about the sight line.
  function providerAndPlainFiles({ withUnreadableRow }) {
    const track = AIRCRAFT_REFERENCE.tracks.A;
    const feet = (metres) => metres / 0.3048;
    const provider = ['Timestamp,UTC,Callsign,Position,Altitude,Speed,Direction',
      ...track.rows.map((r) => `${Date.parse(r.time) / 1000},${r.time},SYN001,"${r.lat}, ${r.lon}",${feet(r.altitude_m)},0,0`),
      ...(withUnreadableRow ? [`${Date.parse('2026-11-04T12:00:07.000Z') / 1000},2026-11-04T12:00:07.000Z,SYN001,"no position here",9000,0,0`] : [])].join('\n');
    const plain = ['time,lat,lon,altitude,callsign', ...track.rows.map((r) => `${r.time},${r.lat},${r.lon},${feet(r.altitude_m)},SYN001`)].join('\n');
    return { provider, plain, rowsInProvider: track.rows.length + (withUnreadableRow ? 1 : 0), unreadableRowNumber: track.rows.length + 2 };
  }

  test('reads a provider playback file picked in the real file input: says how it was read, lists the row it did not read, and gives the result the same rows give in the plain layout (SYNTHETIC rows)', async ({ page }) => {
    test.setTimeout(120000);
    const files = providerAndPlainFiles({ withUnreadableRow: true });
    const { panel, requests } = await openScrubResult(page, { tracksFile: { name: 'playback.csv', csv: files.provider, unit: 'ft' } });
    // the hint names the layout and says the file does not give its own altitude unit or reference
    await expect(panel.locator('[data-exclusion-tracks-note]')).toContainText('provider playback');
    await expect(panel.locator('[data-exclusion-tracks-note]')).toContainText('does not say');

    // how the file was read: the layout, the counts, and the one row that was not read, with its row number (the header is row 1) and its reason
    const section = panel.locator('[data-tracks-file]');
    await expect(section).toBeVisible();
    await expect(section.locator('[data-tracks-file-note]')).toContainText('Read as the provider playback layout');
    await expect(section.locator('[data-tracks-file-count]')).toHaveText(`${files.rowsInProvider} rows in the file; 1 was not read.`);
    await expect(section.locator('[data-tracks-file-rejected] li')).toHaveText([`Row ${files.unreadableRowNumber}: the position is not "latitude, longitude"`]);
    await expect(section).toContainText('Row numbers are the file\'s: the first line is row 1, and a blank line is a row.');

    // the aircraft is the callsign the file carries (a label, not an identification), and it is a candidate at the moment the sight line is aimed at it
    const candidates = panel.locator('[data-testid="candidates"]');
    await expect(candidates.locator('[data-candidate="SYN001"]')).toHaveCount(1);
    const fromProvider = { headline: await panel.locator('[data-testid="conclusion-headline"]').textContent(), candidates: await candidates.textContent() };

    // the receipt carries the same section, still not certified, and its digest is the one on the page
    const [download] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Download the receipt (JSON)' }).click()]);
    const receipt = JSON.parse(readFileSync(await download.path(), 'utf8'));
    expect(receipt).toMatchObject({ contract: 'sky-exclusion-v1', certification: { status: 'NOT_CERTIFIED' } });
    expect(receipt.tracksFile).toMatchObject({ format: 'CSV', layout: 'provider-playback', rows: files.rowsInProvider, rejected: { count: 1, listedCount: 1 } });
    expect(receipt.tracksFile.rejected.listed).toEqual([expect.objectContaining({ index: files.unreadableRowNumber, reason: 'the position is not "latitude, longitude"' })]);
    await expect(panel.locator('[data-testid="digest"]')).toHaveText(receipt.contentDigest);

    // the same rows in the plain layout give the same sight-line result, and there is nothing to say about how that file was read
    // exact: the section that says how the first file was read is a region whose name also contains "tracks file"
    await panel.getByLabel('Tracks file', { exact: true }).setInputFiles({ name: 'plain.csv', mimeType: 'text/csv', buffer: Buffer.from(files.plain) });
    await expect(panel.locator('[data-exclusion-file]')).toContainText('plain.csv');
    await panel.getByRole('button', { name: 'Check against ordinary explanations' }).click();
    await expect(panel.locator('[data-tracks-file]')).toHaveCount(0);
    await expect(candidates.locator('[data-candidate="SYN001"]')).toHaveCount(1);
    expect({ headline: await panel.locator('[data-testid="conclusion-headline"]').textContent(), candidates: await candidates.textContent() }).toEqual(fromProvider);

    // the file was read in the browser and its name or rows went nowhere
    expect(requests.filter((r) => /playback|plain\.csv|SYN001/.test(r.url))).toEqual([]);
    expect(requests.filter((r) => r.method !== 'GET' && !new URL(r.url).pathname.startsWith('/api/'))).toEqual([]);
  });

  test('opens the 3D view over terrain only on the person\'s word, draws the check\'s sky in it with the real engine, moves the camera by keys, buttons and drag, and follows the scrubber (SYNTHETIC aircraft)', async ({ page }, testInfo) => {
    // Cesium (lazy-loaded, software WebGL) is slow to start and to draw
    test.setTimeout(240000);
    await mockCudem(page);
    await mockGeoid(page);
    const { panel, requests } = await openScrubResult(page);
    // Hosts are compared exactly, not by pattern: a pattern such as /cdn\.proj\.org/ would also accept https://evil.example/?x=cdn.proj.org.
    const TERRAIN_HOSTS = new Set(['noaa-nos-coastal-lidar-pds.s3.amazonaws.com', 'cdn.proj.org']);
    const READ_HOSTS = new Set(['services.swpc.noaa.gov', 'celestrak.org']);
    const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
    const hostOf = (url) => new URL(url).hostname;
    const toTerrainHosts = () => requests.filter((r) => TERRAIN_HOSTS.has(hostOf(r.url)));

    // Before it is opened: what it asks and of whom is said, and nothing has been requested from either host.
    const disclosure = panel.locator('[data-exclusion-3d-disclosure]');
    await expect(disclosure).toContainText('noaa-nos-coastal-lidar-pds.s3.amazonaws.com');
    await expect(disclosure).toContainText('cdn.proj.org');
    await expect(disclosure).toContainText('no map imagery is requested');
    await expect(panel.locator('[data-sky-dome]')).toHaveCount(0);
    expect(toTerrainHosts()).toEqual([]);

    await panel.getByRole('button', { name: 'Open the 3D view' }).click();
    const dome = panel.locator('[data-sky-dome]');
    await expect(dome).toHaveAttribute('data-ready', 'true', { timeout: 90000 });
    // the terrain is the uniform-datum CUDEM, put on the ellipsoid with the geoid, and the engine drew entities (the observer, the ray, its cone and edges, the aircraft)
    await expect(dome).toHaveAttribute('data-terrain', 'noaa-ncei-cudem-pr-ninth-m9525');
    await expect(dome).toHaveAttribute('data-geoid', 'applied');
    await expect(dome.locator('[data-sky-dome-terrain]')).toContainText('GEOID18');
    expect(Number(await dome.getAttribute('data-entity-count'))).toBeGreaterThanOrEqual(9);
    await expect.poll(async () => toTerrainHosts().length, { timeout: 60000 }).toBeGreaterThan(0);

    // It starts at the observer, looking along the sight line, and the ENGINE's camera reads back the same heading and pitch.
    const pass = AIRCRAFT_REFERENCE.scenarios.find((scenario) => scenario.name === 'A pass through the sight line');
    const number = async (name) => Number(await dome.getAttribute(name));
    await expect(dome).toHaveAttribute('data-view-mode', 'eye');
    expect(await number('data-heading')).toBeCloseTo(pass.azimuth, 2);
    expect(await number('data-camera-heading')).toBeCloseTo(pass.azimuth, 2);
    expect(await number('data-camera-pitch')).toBeCloseTo(pass.elevation, 2);
    const view = dome.getByRole('group', { name: /3D view of the sky/ });
    await view.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await view.screenshot({ path: testInfo.outputPath('dome-eye.png') });

    // The keys turn the engine's camera, not only the page's idea of it.
    await view.focus();
    await page.keyboard.press('ArrowLeft');
    expect(await number('data-heading')).toBeCloseTo(pass.azimuth - 10, 2);
    expect(await number('data-camera-heading')).toBeCloseTo(pass.azimuth - 10, 2);
    await page.keyboard.press('ArrowUp');
    expect(await number('data-camera-pitch')).toBeCloseTo(pass.elevation + 10, 2);
    await page.keyboard.press('Tab');
    await expect(view).not.toBeFocused();

    // From outside: the same buttons, framed on the aircraft, then on everything (the ranges are metres).
    await dome.getByRole('button', { name: 'Frame the aircraft' }).click();
    await expect(dome).toHaveAttribute('data-view-mode', 'orbit');
    const near = await number('data-range');
    expect(near).toBeGreaterThan(2000);
    // the engine's pitch is read at the camera, the model's at the framed point: they differ by the Earth's curvature over the range, well under half a degree
    expect(await number('data-camera-pitch')).toBeCloseTo(-20, 0);
    await view.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await view.screenshot({ path: testInfo.outputPath('dome-framed.png') });

    await dome.getByRole('button', { name: 'Frame everything, satellites too' }).click();
    expect(await number('data-range')).toBeGreaterThanOrEqual(near);
    await dome.getByRole('button', { name: 'Frame the aircraft' }).click();

    // A drag moves the camera round what is framed: 80 px to the right is 20 degrees.
    const before = await number('data-heading');
    const box = await view.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    expect(((await number('data-heading')) - before + 360) % 360).toBeCloseTo(20, 1);
    expect(await number('data-camera-heading')).toBeCloseTo(await number('data-heading'), 1);

    // The scrubber moves the aircraft in the list and leaves the camera where the person put it.
    const rowA = dome.locator('[data-sky-dome-row="A"]');
    const rowBefore = await rowA.textContent();
    const cameraBefore = { heading: await number('data-camera-heading'), pitch: await number('data-camera-pitch'), range: await number('data-range') };
    await panel.getByRole('button', { name: 'Step later' }).click();
    await panel.getByRole('button', { name: 'Step later' }).click();
    await expect(rowA).not.toHaveText(rowBefore);
    expect(await number('data-camera-heading')).toBeCloseTo(cameraBefore.heading, 6);
    expect(await number('data-camera-pitch')).toBeCloseTo(cameraBefore.pitch, 6);
    expect(await number('data-range')).toBeCloseTo(cameraBefore.range, 1);

    // The page does not scroll sideways for it, and the list says what the view does with every object.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await expect(dome.locator('[data-sky-dome-list]')).toContainText('aircraft, candidate');

    // Closing it takes the engine away, and nothing but terrain and the geoid left the browser for it: no map imagery, nothing else about the check.
    await panel.getByRole('button', { name: 'Close the 3D view' }).click();
    await expect(panel.locator('[data-sky-dome]')).toHaveCount(0);
    const outside = requests.filter((r) => !LOCAL_HOSTS.has(hostOf(r.url)));
    expect(outside.filter((r) => !TERRAIN_HOSTS.has(hostOf(r.url)) && !READ_HOSTS.has(hostOf(r.url)))).toEqual([]);
    // no map imagery host, whatever its subdomain (anchored to the end of the hostname, so a path or query that merely names one cannot stand in for it)
    expect(requests.filter((r) => /(?:^|\.)(?:cartocdn\.com|arcgisonline\.com|nationalmap\.gov|openstreetmap\.org)$/.test(hostOf(r.url)))).toEqual([]);
    expect(requests.filter((r) => r.method !== 'GET' && !new URL(r.url).pathname.startsWith('/api/'))).toEqual([]);
    expect(requests.filter((r) => /tracks\.csv|Reported|azimuth/.test(r.url))).toEqual([]);
  });

  test('says that the 3D view is not available, and still lists everything, when the browser has no WebGL', async ({ page }) => {
    await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
    const { panel, requests } = await openScrubResult(page);
    await panel.getByRole('button', { name: 'Open the 3D view' }).click();
    const dome = panel.locator('[data-sky-dome]');
    await expect(dome.locator('[data-sky-dome-fallback]')).toContainText('This browser cannot draw 3D (WebGL is not available)');
    await expect(dome).toHaveAttribute('data-status', 'unsupported');
    await expect(dome.getByRole('button', { name: 'Frame the aircraft' })).toHaveCount(0);
    // the reference instant falls between two reports of A, so the row says it is interpolated, not observed
    await expect(dome.locator('[data-sky-dome-row="A"]')).toContainText('yes, interpolated');
    const TERRAIN_HOSTS = new Set(['noaa-nos-coastal-lidar-pds.s3.amazonaws.com', 'cdn.proj.org']);
    expect(requests.filter((r) => TERRAIN_HOSTS.has(new URL(r.url).hostname))).toEqual([]);
  });

  test('moves through the observation window: a slider that answers its keys, step and Play, a candidate at its closest approach, a chart that follows, and a result that does not change', async ({ page }) => {
    test.setTimeout(120000);
    const { panel, requests, reported } = await openScrubResult(page);
    const scrub = panel.locator('[data-exclusion-scrub]');
    await expect(scrub.locator('[data-scrub-banner]')).toContainText('A view, not a result.');
    const slider = scrub.getByRole('slider', { name: 'Time within the window' });
    const chart = panel.locator('[data-exclusion-chart]');
    const aircraft = panel.locator('[data-exclusion-object="A"]');
    await expect(slider).toHaveAttribute('aria-valuetext', '12:02:07 UTC, the reported time');
    await expect(chart).toHaveAttribute('data-exclusion-shown', reported);

    // What the result says before anything is moved.
    const settled = async () => ({
      digest: await panel.locator('[data-testid="digest"]').textContent(),
      headline: await panel.locator('[data-testid="conclusion-headline"]').textContent(),
      text: await panel.locator('[data-testid="conclusion-text"]').textContent(),
      candidates: await panel.locator('[data-testid="candidates"]').textContent(),
      notChecked: await panel.locator('[data-exclusion-not-checked]').textContent(),
    });
    const before = await settled();
    const atReported = await aircraft.getAttribute('transform');
    const chartAtReported = await chart.innerHTML();

    // The keys of a slider, in a real browser: Home and End are the ends of the window, the arrows a step, the Page keys more than a step.
    await slider.focus();
    await page.keyboard.press('Home');
    await expect(slider).toHaveAttribute('aria-valuetext', '12:01:57 UTC, -10 s from the reported time');
    await expect(chart).toHaveAttribute('data-exclusion-shown', '2026-11-04T12:01:57.000Z');
    await page.keyboard.press('ArrowRight');
    await expect(slider).toHaveAttribute('aria-valuetext', '12:01:58 UTC, -9 s from the reported time');
    await page.keyboard.press('End');
    await expect(slider).toHaveAttribute('aria-valuetext', '12:02:17 UTC, +10 s from the reported time');
    await expect(chart).toHaveAttribute('data-exclusion-shown', '2026-11-04T12:02:17.000Z');
    await expect(chart.locator('svg')).toHaveAttribute('aria-label', /^Sky at the instant shown, 2026-11-04T12:02:17Z UTC, \+10 s from the reported time: /);
    // the aircraft is somewhere else at the end of the window, and the chart's key says which instant it is drawn at
    expect(await aircraft.getAttribute('transform')).not.toBe(atReported);
    await expect(panel.locator('[data-exclusion-chart-key]')).toContainText('Positions are at the instant shown (+10 s from the reported time)');
    const atEnd = Number(await slider.inputValue());
    await page.keyboard.press('PageDown');
    expect(Number(await slider.inputValue())).toBeLessThan(atEnd - 1);
    await page.keyboard.press('PageUp');
    expect(Number(await slider.inputValue())).toBe(atEnd);

    // The step buttons and the way back.
    await scrub.getByRole('button', { name: 'Step earlier' }).click();
    expect(Number(await slider.inputValue())).toBe(atEnd - 1);
    await scrub.getByRole('button', { name: 'Back to the reported time' }).click();
    await expect(slider).toHaveAttribute('aria-valuetext', '12:02:07 UTC, the reported time');
    expect(await chart.innerHTML()).toBe(chartAtReported);
    await expect(scrub.getByRole('button', { name: 'Back to the reported time' })).toBeDisabled();

    // A candidate at its closest approach: not the reported time, so the button moves the chart, and says what is inside the sight line then.
    const showA = panel.locator('[data-candidate="A"]').getByRole('button', { name: /Show at closest approach/ });
    await expect(showA).toHaveAttribute('aria-pressed', 'false');
    await showA.click();
    await expect(showA).toHaveAttribute('aria-pressed', 'true');
    await expect(slider).toHaveAttribute('aria-valuetext', '12:02:04 UTC, -3 s from the reported time');
    await expect(scrub.locator('[data-scrub-readout]')).toContainText(/Inside the sight line now: .*A \((OBSERVED|INTERPOLATED)\)/);

    // Play never starts by itself; played from the start it reaches the end of the window and stops there.
    await slider.focus();
    await page.keyboard.press('Home');
    await page.clock.runFor(5000);
    await expect(slider).toHaveAttribute('aria-valuetext', '12:01:57 UTC, -10 s from the reported time');
    await scrub.getByRole('button', { name: 'Play' }).click();
    await expect(scrub.getByRole('button', { name: 'Pause' })).toBeVisible();
    await page.clock.runFor(26000);
    await expect(slider).toHaveAttribute('aria-valuetext', '12:02:17 UTC, +10 s from the reported time');
    await expect(scrub.getByRole('button', { name: 'Play' })).toBeVisible();

    // None of it touched the result: the receipt's digest, the conclusion, the candidates and what was not checked are as they were.
    expect(await settled()).toEqual(before);
    expect(before.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

    // Nothing left the browser while it moved.
    const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
    const READ_HOSTS = new Set(['services.swpc.noaa.gov', 'celestrak.org']);
    const hostOf = (url) => new URL(url).hostname;
    const outside = requests.filter((r) => !LOCAL_HOSTS.has(hostOf(r.url)));
    expect(outside.filter((r) => r.method !== 'GET' || !READ_HOSTS.has(hostOf(r.url)))).toEqual([]);
    expect(requests.filter((r) => r.method !== 'GET' && !new URL(r.url).pathname.startsWith('/api/'))).toEqual([]);
    expect(requests.filter((r) => /tracks\.csv|12:0[12]:/.test(decodeURIComponent(r.url)))).toEqual([]);
  });

  test('empties the tracks file input on Clear, so it does not go on showing a file the form has dropped', async ({ page }) => {
    test.setTimeout(120000);
    const { panel } = await openScrubResult(page);
    const input = panel.getByLabel('Tracks file');
    await expect(panel.locator('[data-exclusion-file]')).toContainText('tracks.csv');
    expect(await input.evaluate((el) => el.files.length)).toBe(1);
    await panel.getByRole('button', { name: 'Clear everything' }).click();
    await expect(panel.locator('[data-exclusion-file]')).toHaveCount(0);
    // the control itself holds no file either, so the same file can be picked again (a browser sends no change for an unchanged choice)
    expect(await input.evaluate((el) => ({ files: el.files.length, value: el.value }))).toEqual({ files: 0, value: '' });
  });

  test('offers no Play to someone whose device asks for less motion, and the slider still moves the chart', async ({ page }) => {
    test.setTimeout(120000);
    const { panel } = await openScrubResult(page, { reducedMotion: true });
    const scrub = panel.locator('[data-exclusion-scrub]');
    await expect(scrub.getByRole('button', { name: 'Play' })).toBeDisabled();
    await expect(scrub.locator('[data-scrub-reduced]')).toContainText('Play is off because your device asks for less motion');
    const slider = scrub.getByRole('slider', { name: 'Time within the window' });
    await slider.focus();
    await page.keyboard.press('End');
    await expect(slider).toHaveAttribute('aria-valuetext', '12:02:17 UTC, +10 s from the reported time');
    await expect(panel.locator('[data-exclusion-chart]')).toHaveAttribute('data-exclusion-shown', '2026-11-04T12:02:17.000Z');
  });

  test('refuses an observer it cannot compute for, in words, with no readout', async ({ page }) => {
    await mockApi(page);
    await mockSwpc(page);
    await mockCelesTrak(page);
    await page.goto('/skywatcher?view=sky&lat=95&lon=-66&t=2026-10-16T00:30:00Z', { waitUntil: 'networkidle' });
    await expect(page.getByRole('alert').first()).toContainText('Latitude must be between -90 and 90 degrees.');
    await expect(page.locator('[data-sky-sun]')).toHaveCount(0);
  });
});

// Source Monitor (ADR 0013): read-only MonitoredSources rows projected by
// `hub ingest` from each producer's source_monitors stream. Timestamps are relative
// to now because freshness is computed against the viewer's clock.
const daysAgo = (days) => new Date(Date.now() - days * 86400000).toISOString();
const STREAM_ADAPTER = 'source_monitors stream (producer export)';
const MONITOR_ROWS = [
  {
    id: 'ovnis-pr:SRC-0001', monitor_id: 'ovnis-pr:SRC-0001', producer: 'ovnis-pr', source_id: 'SRC-0001',
    name: 'AARO Case Archive', producer_family: 'USAF', evidence_tier: 'T1', cadence: 'yearly',
    cadence_window_seconds: 366 * 86400, status: 'active', origin: 'stream',
    last_success_basis: 'NOT_RECORDED', last_success_at: null, producer_last_package_at: daysAgo(10),
    lineage: { registry_path: 'data/reference/source_registry.csv', adapter: STREAM_ADAPTER }, observed_at: daysAgo(10),
  },
  {
    id: 'moneysweep-pr:usaspending_prime', monitor_id: 'moneysweep-pr:usaspending_prime', producer: 'moneysweep-pr',
    source_id: 'usaspending_prime', name: 'usaspending_prime', producer_family: 'federal', evidence_tier: null,
    cadence: 'weekly', cadence_window_seconds: 7 * 86400, status: 'partial', origin: 'stream',
    last_success_basis: 'NOT_RECORDED', last_success_at: null, producer_last_package_at: daysAgo(30),
    lineage: { registry_path: 'reports/source_registry_status.csv', adapter: STREAM_ADAPTER }, observed_at: daysAgo(30),
  },
];
const MONITOR_SUMMARY = [{
  id: 'source_monitor_summary', schema_version: 'prii_source_monitor_v1',
  generated_at: daysAgo(0), total: 2, error_count: 1, stream_producers: ['moneysweep-pr', 'ovnis-pr'],
  producers: {
    'moneysweep-pr': { origin: 'stream', count: 1, package_created_at: daysAgo(30), registries: ['reports/source_registry_status.csv'], excluded: {}, errors: [] },
    'ovnis-pr': { origin: 'stream', count: 1, package_created_at: daysAgo(10), registries: ['data/reference/source_registry.csv'], excluded: {}, errors: [] },
    'centinelas-pr': { origin: 'stream', count: 0, package_created_at: null, registries: [], excluded: {}, errors: ['reports through the source_monitors stream, but this aggregate has no rows from it'] },
  },
}];
// Detail fragment first: mockApi matches the first fragment the URL contains.
const MONITOR_API = {
  '/entities/MonitoredSources/moneysweep-pr': MONITOR_ROWS[1],
  '/entities/MonitoredSources': MONITOR_ROWS,
  '/entities/SourceMonitorSummary': MONITOR_SUMMARY,
};

test.describe('source monitor', () => {
  test('is reachable from navigation, leads with stale sources and opens a read-only detail', async ({ page }) => {
    await mockApi(page, MONITOR_API);
    await page.goto('/sources', { waitUntil: 'networkidle' });
    await (await openPrimaryNav(page)).getByRole('link', { name: 'Source Monitor', exact: true }).click();
    await expect(page).toHaveURL(/\/source-monitor$/);
    await expect(page.getByRole('heading', { name: 'Source Monitor' })).toBeVisible();
    // An expected producer missing from the aggregate is reported per producer, not hidden.
    await expect(page.getByText('reports through the source_monitors stream, but this aggregate has no rows from it')).toBeVisible();

    const rows = page.locator('table').last().locator('tbody tr');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('moneysweep-pr');
    await expect(rows.first()).toContainText('Stale');
    await expect(rows.nth(1)).toContainText('Fresh');
    await expect(page.getByRole('main').getByRole('button', { name: /^New/ })).toHaveCount(0);

    await rows.first().click();
    await expect(page).toHaveURL(/\/source-monitor\/moneysweep-pr%3Ausaspending_prime$/);
    await expect(page.getByRole('heading', { name: 'usaspending_prime' })).toBeVisible();
    await expect(page.getByText('Reported by the producer in its source_monitors stream.', { exact: false })).toBeVisible();
    await expect(page.getByText('source_monitors stream', { exact: true })).toBeVisible();
    await expect(page.getByText('reports/source_registry_status.csv')).toBeVisible();
    // Opened from the federation table, the way back is the federation view.
    await page.getByRole('link', { name: 'Back to Source Monitor', exact: true }).click();
    await expect(page).toHaveURL(/\/source-monitor$/);
  });

  test('each producer page carries the same table scoped to that producer', async ({ page }) => {
    await mockApi(page, MONITOR_API);
    await page.goto('/moneysweep', { waitUntil: 'networkidle' });
    await page.getByRole('tab', { name: 'Monitor', exact: true }).click();
    const panel = page.getByRole('tabpanel', { name: 'Monitor' });
    await expect(panel.locator('tbody tr')).toHaveCount(1);
    await expect(panel).toContainText('usaspending_prime');
    await expect(panel).not.toContainText('AARO Case Archive');

    await page.goto('/ovnis?tab=sources', { waitUntil: 'networkidle' });
    const ovnis = page.getByRole('tabpanel', { name: 'Monitor' });
    await expect(ovnis.locator('tbody tr')).toHaveCount(1);
    await expect(ovnis).toContainText('AARO Case Archive');
  });

  test('each producer deep link opens its Monitor tab', async ({ page }) => {
    await mockApi(page, MONITOR_API);
    // Skywatcher keeps its tab in ?view=; the other producer pages in ?tab=.
    const links = {
      '/aguayluz?tab=sources': 'aguayluz-pr',
      '/centinelas?tab=sources': 'centinelas-pr',
      '/moneysweep?tab=sources': 'moneysweep-pr',
      '/ovnis?tab=sources': 'ovnis-pr',
      '/skywatcher?view=sources': 'skywatcher-pr',
      '/spiderweb?tab=sources': 'spiderweb-pr',
    };
    for (const [link, producer] of Object.entries(links)) {
      await page.goto(link, { waitUntil: 'networkidle' });
      await expect(page.getByRole('tab', { name: 'Monitor', exact: true }), link).toHaveAttribute('aria-selected', 'true');
      const panel = page.getByRole('tabpanel', { name: 'Monitor' });
      await expect(panel, link).toContainText('Sources this producer monitors');
      const held = MONITOR_ROWS.filter((r) => r.producer === producer);
      if (held.length) await expect(panel.locator('tbody tr'), link).toHaveCount(held.length);
      else await expect(panel, link).toContainText(`No sources from ${producer} in the hub.`);
    }
  });

  test('a source opened from a producer Monitor tab leads back to that tab', async ({ page }) => {
    await mockApi(page, MONITOR_API);
    await page.goto('/moneysweep', { waitUntil: 'networkidle' });
    await page.getByRole('tab', { name: 'Monitor', exact: true }).click();
    await expect(page).toHaveURL(/\/moneysweep\?tab=sources$/);

    await page.getByRole('tabpanel', { name: 'Monitor' }).locator('tbody tr').first().click();
    await expect(page).toHaveURL(/\/source-monitor\/moneysweep-pr%3Ausaspending_prime$/);
    await expect(page.getByRole('heading', { name: 'usaspending_prime' })).toBeVisible();
    await expect(page.getByRole('main').getByRole('link', { name: 'moneysweep-pr', exact: true }))
      .toHaveAttribute('href', '/moneysweep?tab=sources');

    await page.getByRole('link', { name: 'Back to the MoneySweep-PR Monitor tab' }).click();
    await expect(page).toHaveURL(/\/moneysweep\?tab=sources$/);
    await expect(page.getByRole('tab', { name: 'Monitor', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel', { name: 'Monitor' }).locator('tbody tr')).toHaveCount(1);
  });

  test('the Family filter narrows the table to one family', async ({ page }) => {
    await mockApi(page, MONITOR_API);
    await page.goto('/source-monitor', { waitUntil: 'networkidle' });
    const rows = page.locator('table').last().locator('tbody tr');
    await expect(rows).toHaveCount(2);

    await page.getByRole('combobox', { name: 'Family' }).click();
    // The options are the families in the rows, not a fixed list.
    await expect(page.getByRole('option')).toHaveText(['All Family', 'federal', 'USAF']);
    await page.getByRole('option', { name: 'federal', exact: true }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('usaspending_prime');

    await page.getByRole('combobox', { name: 'Family' }).click();
    await page.getByRole('option', { name: 'All Family', exact: true }).click();
    await expect(rows).toHaveCount(2);
  });

  test('a stream row is measured from its own last success (ADR 0013)', async ({ page }) => {
    const streamRow = {
      id: 'aguayluz-pr:nwps_gauges', monitor_id: 'aguayluz-pr:nwps_gauges', producer: 'aguayluz-pr',
      source_id: 'nwps_gauges', name: 'NWPS river gauges', producer_family: 'HYDROMETEOROLOGY', evidence_tier: null,
      cadence: 'realtime', cadence_window_seconds: 7200, status: 'unknown', origin: 'stream',
      producer_last_package_at: daysAgo(30), last_success_basis: 'OUTPUT_DERIVED',
      last_success_at: new Date(Date.now() - 3600 * 1000).toISOString(),
      lineage: { registry_path: 'config/hydromet_sources.v1.json', adapter: 'source_monitors stream (producer export)' },
    };
    await mockApi(page, {
      '/entities/MonitoredSources': [streamRow],
      '/entities/SourceMonitorSummary': [{
        id: 'source_monitor_summary', total: 1, error_count: 0, generated_at: daysAgo(0), stream_producers: ['aguayluz-pr'],
        producers: { 'aguayluz-pr': { origin: 'stream', count: 1, package_created_at: daysAgo(30), registries: ['config/hydromet_sources.v1.json'], excluded: {}, errors: [] } },
      }],
    });
    await page.goto('/source-monitor', { waitUntil: 'networkidle' });
    await expect(page.locator('[data-origin="stream"]')).toHaveText('source_monitors stream');
    const row = page.locator('table').last().locator('tbody tr').first();
    // The package is 30 days old, but the source itself succeeded an hour ago.
    await expect(row).toContainText('Fresh');
    await expect(row.locator('[data-freshness-kind="last_success"]')).toHaveText('last success · from outputs');
  });

  test('a source dropped from its stream is reported, not substituted', async ({ page }) => {
    await mockApi(page, { '/entities/MonitoredSources/ovnis-pr': { __status: 404, detail: 'MonitoredSources/ovnis-pr:GONE not found' } });
    await page.goto('/source-monitor/ovnis-pr%3AGONE', { waitUntil: 'networkidle' });
    await expect(page.getByText('Monitored source not found')).toBeVisible();
  });
});

// Build Observatory (build-observatory-v01). The page reads a JSON snapshot the person picks from their own disk, in the browser, and sends nothing. It is audit-only: a snapshot's
// own claim that a gate passed is shown as PROVISIONAL, never as verified, and anything that is missing, stale or malformed is UNKNOWN, never empty or clear.
const OBS_SHA = 'a'.repeat(40);
const OBS_OTHER_SHA = 'b'.repeat(40);
const obsGate = (state, evidenceSha = OBS_SHA) => ({ id: 'unit', required: true, state, evidence_id: 'run-1', evidence_sha: evidenceSha });
const obsNode = (id, name, gates) => ({ id, name, source_sha: OBS_SHA, requirement_ids: [`REQ-${id}`], gates });
const OBS_SNAPSHOT = {
  sha: OBS_SHA,
  components: [
    obsNode('api', 'Hub API', [obsGate('PASS')]),
    obsNode('ui', 'Hub UI', [obsGate('PASS', OBS_OTHER_SHA)]),
    obsNode('etl', 'Hub ETL', [obsGate('FAIL')]),
  ],
  edges: [{ id: 'e1', source: 'ui', target: 'api', relationship_type: 'DECLARED_DEPENDENCY' }],
};
const obsFile = (body, name = 'snapshot.json') => ({ name, mimeType: 'application/json', buffer: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)) });

test.describe('build observatory', () => {
  const observatory = (page) => page.getByTestId('build-observatory');
  test('is reachable from the navigation and, with no snapshot, says the state is unknown and that an empty view is not proof of completion', async ({ page }) => {
    await mockApi(page);
    await page.goto('/sources', { waitUntil: 'networkidle' });
    await (await openPrimaryNav(page)).getByRole('link', { name: 'Build Observatory', exact: true }).click();
    await expect(page).toHaveURL(/\/build-observatory$/);
    await expect(page.getByRole('heading', { name: 'Federation Build Observatory', level: 1 })).toBeVisible();
    await expect(page.getByTestId('build-observatory')).toBeVisible();
    await expect((await openPrimaryNav(page)).locator('[aria-current="page"]')).toHaveAccessibleName('Build Observatory');
    await expect(observatory(page).getByRole('status')).toHaveText('UNKNOWN — Snapshot absent or invalid');
    await expect(page.getByText('No components available in this filter. This is not proof that work is complete.')).toBeVisible();
    await expect(page.getByText('No dependency edges in this snapshot; absence is not proof of independence.')).toBeVisible();
    await expect(page.getByText('files remain in this browser', { exact: false })).toBeVisible();
  });

  test('reads a snapshot from the person\'s own disk, shows a gate it claims passed only as PROVISIONAL, and sends nothing', async ({ page }, testInfo) => {
    await mockApi(page);
    await page.goto('/build-observatory', { waitUntil: 'networkidle' });
    const requests = [];
    page.on('request', (request) => requests.push({ url: request.url(), method: request.method(), body: request.postData() ?? '' }));

    await page.getByLabel('Load a local, reviewed JSON graph snapshot').setInputFiles(obsFile(OBS_SNAPSHOT));
    await expect(observatory(page).getByRole('status')).toHaveText(`Snapshot SHA: ${OBS_SHA} — 3 nodes, 1 edges`);
    // what the snapshot claims is not what is shown: a claimed pass is untrusted, stale evidence is unknown, a failed gate is blocked
    await expect(observatory(page).getByRole('button', { name: 'Hub API: PROVISIONAL' })).toBeVisible();
    await expect(observatory(page).getByRole('button', { name: 'Hub UI: UNKNOWN' })).toBeVisible();
    await expect(observatory(page).getByRole('button', { name: 'Hub ETL: BLOCKED' })).toBeVisible();
    await expect(observatory(page).locator('button[aria-label$=": PASS"]')).toHaveCount(0);

    // the inspector gives the reason and the gate records of the component picked
    await observatory(page).getByRole('button', { name: 'Hub UI: UNKNOWN' }).click();
    const inspector = observatory(page).getByRole('complementary', { name: 'Node evidence inspector' });
    await expect(inspector).toContainText('UNKNOWN: Mandatory evidence missing or stale');
    await expect(inspector).toContainText('Component ID: ui');
    await expect(inspector).toContainText('unit: PASS — run-1');
    await observatory(page).getByRole('button', { name: 'Hub API: PROVISIONAL' }).click();
    await expect(inspector).toContainText('PROVISIONAL: Local snapshot is untrusted: gates asserted but authoritative provenance not verified');

    // a declared edge is a declaration, not a verified integration
    const edge = observatory(page).locator('li', { hasText: 'DECLARED_DEPENDENCY' });
    await expect(edge).toContainText('Hub UI');
    await expect(edge).toContainText('Hub API');
    await expect(edge).toContainText('NOT CERTIFIED');
    await expect(page.getByText('No dependency edges in this snapshot')).toHaveCount(0);

    // nothing can be verified from a local file, so the verified-only view is empty, and says that is not proof either
    await observatory(page).getByRole('button', { name: 'Verified only' }).click();
    await expect(observatory(page).getByRole('button', { name: 'Verified only' })).toHaveAttribute('aria-pressed', 'true');
    await expect(observatory(page).locator('button[aria-label*=": "]')).toHaveCount(0);
    await expect(page.getByText('No components available in this filter. This is not proof that work is complete.')).toBeVisible();
    await observatory(page).getByRole('button', { name: 'Remaining dark' }).click();
    await expect(observatory(page).getByRole('button', { name: 'Hub API: PROVISIONAL' })).toBeVisible();
    await observatory(page).getByRole('button', { name: 'All', exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('build-observatory.png'), fullPage: true });

    // the file stayed in the browser: nothing was posted, and nothing that left carries the snapshot
    expect(requests.filter((r) => r.method !== 'GET')).toEqual([]);
    expect(JSON.stringify(requests)).not.toContain(OBS_SHA);
    expect(JSON.stringify(requests)).not.toContain('Hub API');
  });

  test('refuses a file over 2 MB, and reads a malformed file as unknown, never as an empty or clear snapshot', async ({ page }) => {
    await mockApi(page);
    await page.goto('/build-observatory', { waitUntil: 'networkidle' });
    const input = page.getByLabel('Load a local, reviewed JSON graph snapshot');
    await input.setInputFiles({ name: 'big.json', mimeType: 'application/json', buffer: Buffer.alloc(2_000_001, 0x20) });
    await expect(observatory(page).getByRole('alert')).toHaveText('Snapshot exceeds 2 MB limit');
    await expect(observatory(page).getByRole('status')).toHaveText('UNKNOWN — Snapshot absent or invalid');
    await input.setInputFiles(obsFile('{ not json', 'broken.json'));
    await expect(observatory(page).getByRole('status')).toHaveText('UNKNOWN — Malformed JSON snapshot');
    await expect(observatory(page).getByRole('alert')).toHaveCount(0);
    // a snapshot that names a component twice, or an edge to nothing, is invalid, not silently trimmed
    await input.setInputFiles(obsFile({ ...OBS_SNAPSHOT, components: [OBS_SNAPSHOT.components[0], OBS_SNAPSHOT.components[0]] }, 'dup.json'));
    await expect(observatory(page).getByRole('status')).toHaveText('UNKNOWN — Duplicate or invalid component identifiers');
    await input.setInputFiles(obsFile({ ...OBS_SNAPSHOT, edges: [{ id: 'e9', source: 'api', target: 'missing' }] }, 'orphan.json'));
    await expect(observatory(page).getByRole('status')).toHaveText('UNKNOWN — Orphan or duplicate dependency edges');
    await expect(observatory(page).locator('button[aria-label*=": "]')).toHaveCount(0);
  });
});

// Phase 7, P7-A: the Environment tab's earthquake panel. The catalogue is served with the REAL answers frozen from the U.S. Geological Survey (and its CORS
// header), and the page's clock is fixed to the moment they were read, so the window is the one they were asked for.
const USGS_EARTHQUAKES = readJson('../../src/environment/fixtures/usgsEarthquakes.json');
// Phase 7, P7-B: the weather panel, served with the REAL answers frozen from the National Weather Service (and its CORS header). A station the service holds no report for
// answers with the service's own 404 problem document, which is also real.
const NWS_OBSERVATIONS = readJson('../../src/environment/fixtures/nwsObservations.json');
// Phase 7, P7-F: the gauge panel, served with the REAL answers frozen from the U.S. Geological Survey Water Data API (and its CORS header, which the real service sends on
// every answer). Nothing is asked of it until the button is pressed.
const USGS_GAUGES = readJson('../../src/environment/fixtures/usgsGauges.json');

test.describe('aguayluz environment', () => {
  const NWS_HEADERS = { 'access-control-allow-origin': '*' };
  const serveWeather = async (page, seen = []) => {
    await page.route('https://api.weather.gov/**', (route) => {
      const request = route.request();
      const url = new URL(request.url());
      seen.push({ url: request.url(), method: request.method(), path: url.pathname, search: url.search });
      if (url.pathname === '/stations') return route.fulfill({ status: 200, contentType: 'application/geo+json', headers: NWS_HEADERS, body: JSON.stringify(NWS_OBSERVATIONS.stations) });
      const station = /^\/stations\/([^/]+)\/observations\/latest$/.exec(url.pathname)?.[1];
      const real = station ? NWS_OBSERVATIONS.latest[station] : null;
      if (real && real.status === 200) return route.fulfill({ status: 200, contentType: 'application/geo+json', headers: NWS_HEADERS, body: JSON.stringify(real.answer) });
      if (station) return route.fulfill({ status: 404, contentType: 'application/problem+json', headers: NWS_HEADERS, body: JSON.stringify(NWS_OBSERVATIONS.noObservation.answer) });
      return route.fulfill({ status: 500, contentType: 'text/plain', headers: NWS_HEADERS, body: 'unexpected request' });
    });
  };
  const serveCatalogue = async (page, seen) => {
    await page.route('https://earthquake.usgs.gov/**', (route) => {
      const request = route.request();
      const url = new URL(request.url());
      seen.push({ url: request.url(), method: request.method(), floor: url.searchParams.has('minmagnitude'), kind: url.pathname.split('/').pop() });
      const floor = url.searchParams.has('minmagnitude');
      const count = url.pathname.endsWith('/count');
      const body = count ? (floor ? USGS_EARTHQUAKES.countWithFloor : USGS_EARTHQUAKES.countAllMagnitudes) : (floor ? USGS_EARTHQUAKES.listWithFloor : USGS_EARTHQUAKES.listAllMagnitudes);
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    });
  };

  test('reads the earthquake catalogue only when the tab is opened, says what a count is, refuses a radius of 0, and shows no number when the read fails', async ({ page }, testInfo) => {
    await page.clock.setFixedTime(new Date(USGS_EARTHQUAKES.retrievedAt));
    await mockApi(page);
    const seen = [];
    const weather = [];
    await serveCatalogue(page, seen);
    await serveWeather(page, weather);

    // Nothing is asked of the Survey or of the Weather Service while another tab is showing.
    await page.goto('/aguayluz', { waitUntil: 'networkidle' });
    expect(seen).toEqual([]);
    expect(weather).toEqual([]);

    await page.getByRole('tab', { name: 'Environment' }).click();
    await expect(page).toHaveURL(/tab=environment/);
    const panel = page.locator('[data-seismic]');
    await expect(panel.locator('[data-seismic-source]')).toContainText('earthquake.usgs.gov');
    await expect(panel.locator('[data-seismic-source]')).toContainText('and nothing else');

    // The count carries its floor, radius, centre and window, and the count at every magnitude is beside it.
    await expect(panel.locator('[data-seismic-count]')).toHaveText('23 earthquakes of magnitude 2.5 or more within 300 km of 18.2, -66.5 in the last 7 days');
    await expect(panel.locator('[data-seismic-all]')).toContainText(`At every magnitude the catalogue holds ${USGS_EARTHQUAKES.countAllMagnitudes.count}`);
    await expect(panel.locator('[data-seismic-read]')).toContainText('2026-12-08 17:30:33 UTC to 2026-12-15 17:30:33 UTC');
    // asked exactly three questions, all plain GETs of the Survey's service and of nothing else
    expect(seen.map((s) => s.kind).sort()).toEqual(['count', 'count', 'query']);
    for (const s of seen) { expect(s.method).toBe('GET'); expect(s.url).toMatch(/^https:\/\/earthquake\.usgs\.gov\/fdsnws\/event\/1\/(count|query)\?format=geojson&latitude=18\.2&longitude=-66\.5&maxradiuskm=300&/); expect(s.url).toContain('eventtype=earthquake'); }

    // The chart and the table say the same thing, and the table adds up to the count.
    const rows = panel.locator('[data-seismic-trend-table] tbody tr');
    await expect(rows).toHaveCount(7);
    const counts = await rows.evaluateAll((trs) => trs.map((tr) => Number(tr.querySelectorAll('td')[1].textContent)));
    expect(counts.reduce((a, b) => a + b, 0)).toBe(23);
    await expect(panel.locator('[data-seismic-trend] svg')).toHaveAttribute('aria-label', `Earthquakes in each 24 hours of the last 7 days, oldest first: ${counts.join(', ')}.`);
    const events = panel.locator('[data-seismic-events] tbody tr');
    await expect(events).toHaveCount(23);
    for (const href of await panel.locator('[data-seismic-events] a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))) expect(href).toMatch(/^https:\/\/earthquake\.usgs\.gov\//);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await panel.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: testInfo.outputPath('environment.png') });

    // A radius of 0 is refused in words at its field, and nothing more is asked (the service itself would answer it with "0 earthquakes").
    const asked = seen.length;
    await panel.getByLabel('Radius (km)').fill('0');
    await panel.getByRole('button', { name: 'Read the catalogue' }).click();
    await expect(panel.getByRole('alert')).toContainText('false all-clear');
    await expect(panel.getByLabel('Radius (km)')).toBeFocused();
    expect(seen).toHaveLength(asked);
    await expect(panel.locator('[data-seismic-count]')).toContainText('23 earthquakes');

    // Every magnitude: asks two questions, not three, and the headline says so.
    await panel.getByLabel('Radius (km)').fill('300');
    await panel.getByLabel('Magnitude floor').selectOption('');
    await panel.getByRole('button', { name: 'Read the catalogue' }).click();
    await expect(panel.locator('[data-seismic-count]')).toContainText(`${USGS_EARTHQUAKES.countAllMagnitudes.count} earthquakes of every magnitude`);
    expect(seen.length - asked).toBe(2);

    // When the Survey cannot be reached no number is shown at all.
    await page.unroute('https://earthquake.usgs.gov/**');
    await page.route('https://earthquake.usgs.gov/**', (route) => route.abort('failed'));
    await panel.getByRole('button', { name: 'Read the catalogue' }).click();
    await expect(panel.locator('[data-seismic-unavailable]')).toContainText('The earthquake catalogue could not be read.');
    await expect(panel.locator('[data-seismic-unavailable]')).toContainText('not "0 earthquakes"');
    await expect(panel.locator('[data-seismic-count]')).toHaveCount(0);
    await expect(panel.locator('[data-seismic-events]')).toHaveCount(0);

    // Nothing but the Survey's catalogue and the Weather Service's stations left the browser, and nothing was posted.
    const outside = seen.filter((s) => !s.url.startsWith('https://earthquake.usgs.gov/'));
    expect(outside).toEqual([]);
    expect(weather.map((w) => [w.method, w.path + w.search])).toEqual([['GET', '/stations?state=PR&limit=500'], ['GET', '/stations/TJSJ/observations/latest']]);
  });

  test('opens from a deep link, and the tab is in the page\'s own tab list', async ({ page }) => {
    await page.clock.setFixedTime(new Date(USGS_EARTHQUAKES.retrievedAt));
    await mockApi(page);
    const seen = [];
    await serveCatalogue(page, seen);
    await serveWeather(page);
    await page.goto('/aguayluz?tab=environment', { waitUntil: 'networkidle' });
    await expect(page.getByRole('tab', { name: 'Environment' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-seismic-count]')).toContainText('23 earthquakes');
    await expect(page.getByRole('heading', { name: 'Earthquakes', exact: true })).toBeVisible();
  });

  test('reads a weather station only when the tab is opened, decodes what the service left empty from the raw report and says so, and shows no value when there is no report or the read fails', async ({ page }, testInfo) => {
    await page.clock.setFixedTime(new Date(NWS_OBSERVATIONS.retrievedAt));
    await mockApi(page);
    const weather = [];
    await serveCatalogue(page, []);
    await serveWeather(page, weather);
    await page.goto('/aguayluz', { waitUntil: 'networkidle' });
    expect(weather).toEqual([]);

    await page.getByRole('tab', { name: 'Environment' }).click();
    const panel = page.locator('[data-weather]');
    await expect(panel.locator('[data-weather-source]')).toContainText('api.weather.gov');
    await expect(panel.locator('[data-weather-source]')).toContainText('the state code and the station\'s identifier');
    await expect(panel.locator('[data-weather-station]')).toHaveText('San Juan, Luis Munoz Marin International Airport (TJSJ)');
    await expect(panel.locator('[data-weather-list]')).toContainText('157 stations in Puerto Rico');
    // two plain GETs on opening, with nothing in the address but the state code and the station
    expect(weather.map((w) => [w.method, w.path + w.search])).toEqual([['GET', '/stations?state=PR&limit=500'], ['GET', '/stations/TJSJ/observations/latest']]);

    // The raw report is shown as it came; what the service left empty is decoded from it and said to be; what it gave and the report agrees with is the service's.
    await expect(panel.locator('[data-weather-raw]')).toHaveText(NWS_OBSERVATIONS.latest.TJSJ.answer.properties.rawMessage.trim());
    await expect(panel.locator('[data-weather-observed]')).toContainText('Observed 2026-12-15 16:56:00 UTC (1 h 11 min before it was read).');
    const row = (key) => panel.locator(`[data-weather-quantity="${key}"]`);
    await expect(row('temperature')).toHaveAttribute('data-weather-status', 'RAW_ONLY');
    await expect(row('temperature')).toContainText('30.6 °C (87.1 °F)');
    await expect(row('temperature')).toContainText('decoded from the raw report');
    await expect(row('windGust')).toHaveAttribute('data-weather-status', 'AGREE');
    await expect(row('windGust')).toContainText('S: screened, passed levels 1 and 2');
    await expect(row('clouds')).toContainText('scattered (3 to 4 oktas) at 1070 m (3,510 ft)');
    await expect(row('clouds')).toContainText('Layers, not a percentage of the sky.');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await panel.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: testInfo.outputPath('weather.png') });

    // Another station is read only when asked, with its own identifier; a gust the report does not state is not reported, not 0.
    const asked = weather.length;
    await panel.getByLabel('Station', { exact: true }).selectOption('TJBQ');
    expect(weather).toHaveLength(asked);
    await panel.getByRole('button', { name: 'Read the report' }).click();
    await expect(panel.locator('[data-weather-station]')).toHaveText('Aquadilla, Rafael Hernandez Airport (TJBQ)');
    expect(weather.slice(asked).map((w) => w.path)).toEqual(['/stations/TJBQ/observations/latest']);
    await expect(row('windGust')).toHaveAttribute('data-weather-status', 'NOT_REPORTED');
    await expect(row('windGust')).toContainText('not reported');
    await expect(row('clouds')).toContainText('few (1 to 2 oktas) at 1524 m (5,000 ft)');

    // A buoy has no raw report: its fields are shown as given and nothing is checked.
    await panel.getByLabel('Station', { exact: true }).selectOption('41053');
    await panel.getByRole('button', { name: 'Read the report' }).click();
    await expect(panel.locator('[data-weather-rawstate]')).toContainText('The service gave no raw report for this station');
    await expect(panel.locator('[data-weather-raw]')).toHaveCount(0);
    await expect(row('temperature')).toContainText('28.8 °C (83.8 °F)');
    await expect(row('temperature')).toContainText('V: verified, passed levels 1, 2 and 3');

    // A recognized NWS Not Found response is NO_REPORT, with no reading shown.
    await panel.getByLabel('Station', { exact: true }).selectOption('APRS_KP4LA');
    await panel.getByRole('button', { name: 'Read the report' }).click();
    await expect(panel.locator('[data-weather-no-report]')).toContainText('The service returned Not Found for this station’s latest report.');
    await expect(panel.locator('[data-weather-no-report]')).toContainText('not a reading of zero');
    await expect(panel.locator('[data-weather-table]')).toHaveCount(0);

    // When the service cannot be reached no value is shown at all.
    await page.unroute('https://api.weather.gov/**');
    await page.route('https://api.weather.gov/**', (route) => route.abort('failed'));
    await panel.getByLabel('Station', { exact: true }).selectOption('TJSJ');
    await panel.getByRole('button', { name: 'Read the report' }).click();
    await expect(panel.locator('[data-weather-unavailable]')).toContainText('The report could not be read.');
    await expect(panel.locator('[data-weather-unavailable]')).toContainText('not a reading of zero');
    await expect(panel.locator('[data-weather-table]')).toHaveCount(0);
    await expect(panel.locator('[data-weather-raw]')).toHaveCount(0);

    // Nothing but plain GETs of the Weather Service's own addresses left the browser.
    for (const w of weather) { expect(w.method).toBe('GET'); expect(w.url).toMatch(/^https:\/\/api\.weather\.gov\/stations(\?state=PR&limit=500|\/[A-Za-z0-9_]+\/observations\/latest)$/); }
  });

  // Phase 7, P7-C: the station registry and the on-demand check of one station's latest report, over the same frozen answers. The expectations come from the raw frozen files
  // (the list's own names and providers, the METAR text of the report), not from the page's code.
  test('lists the stations only when opened, filters them in the browser without a request, checks one station per press with flags that say how they were decided, and shows no flag value when there is no report or the read fails', async ({ page }, testInfo) => {
    await page.clock.setFixedTime(new Date(NWS_OBSERVATIONS.retrievedAt));
    await mockApi(page);
    const weather = [];
    await serveCatalogue(page, []);
    await serveWeather(page, weather);
    await page.goto('/aguayluz?tab=environment', { waitUntil: 'networkidle' });
    const features = NWS_OBSERVATIONS.stations.features.map((f) => f.properties);
    const registry = page.locator('[data-station-registry]');
    const toggle = registry.locator('[data-registry-toggle]');
    const rows = registry.locator('[data-registry-row]');

    // Closed: the count is in the button, no station is on the page, and nothing beyond the weather panel's own two reads was asked.
    await expect(toggle).toHaveText('Station registry (157 listed)');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(rows).toHaveCount(0);
    expect(weather.map((w) => w.path)).toEqual(['/stations', '/stations/TJSJ/observations/latest']);

    // Open: every station of the list, each with its instrument not covered; opening asks for nothing.
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(rows).toHaveCount(157);
    await expect(registry.locator('[data-registry-instrument]').first()).toHaveText('not covered by any source read');
    expect(weather).toHaveLength(2);

    // Filters work in the browser: by the list's own names and providers, and send nothing.
    const airports = features.filter((f) => /airport/i.test(f.name ?? '')).length;
    await registry.getByLabel('Find a station').fill('airport');
    await expect(rows).toHaveCount(airports);
    await expect(registry.locator('[data-registry-count]')).toHaveText(`Showing ${airports} of 157 stations.`);
    await registry.getByLabel('Find a station').fill('');
    const hads = features.filter((f) => f.provider === 'HADS').length;
    await registry.getByLabel('Provider').selectOption('HADS');
    await expect(rows).toHaveCount(hads);
    await expect(registry.locator('[data-registry-count]')).toHaveText(`Showing ${hads} of 157 stations.`);
    await registry.getByLabel('Find a station').fill('zzzz-no-such-station');
    await expect(registry.locator('[data-registry-none]')).toHaveText('No station matches.');
    await registry.getByLabel('Find a station').fill('');
    await registry.getByLabel('Provider').selectOption('');
    await expect(rows).toHaveCount(157);
    expect(weather).toHaveLength(2);

    // One press, one request. Ponce's report is 31 over M31 in its METAR text: a dew point 62 degrees below the temperature, flagged by this page's rule and said to be decoded from the raw text.
    const row = (id) => registry.locator(`[data-registry-row="${id}"]`);
    const check = (id) => registry.locator(`[data-registry-check="${id}"]`);
    await row('TJPS').scrollIntoViewIfNeeded();
    await row('TJPS').getByRole('button', { name: 'Check TJPS' }).click();
    await expect(check('TJPS')).toBeVisible();
    expect(weather.slice(2).map((w) => [w.method, w.path])).toEqual([['GET', '/stations/TJPS/observations/latest']]);
    await expect(row('TJPS').locator('[data-registry-availability]')).toHaveText('report found');
    const depression = check('TJPS').locator('[data-registry-flag="DEW_POINT_DEPRESSION"]');
    await expect(depression).toHaveAttribute('data-flag-status', 'FLAGGED');
    await expect(depression).toContainText('62.0 °C below the temperature');
    await expect(depression).toContainText('more than 25 °C');
    await expect(depression).toContainText('Decoded from the raw report.');
    await expect(depression).toContainText('screening rule of this page, not a finding about the instrument');
    await expect(check('TJPS').locator('[data-registry-flag="CALIBRATION"]')).toHaveAttribute('data-flag-status', 'NOT_COVERED');
    await expect(check('TJPS')).toContainText('a flag that is not raised is not a verification');

    // A report in order is not flagged, and is not called verified.
    await row('TJSJ').getByRole('button', { name: 'Check TJSJ' }).click();
    await expect(check('TJSJ').locator('[data-registry-flag="DEW_POINT_DEPRESSION"]')).toHaveAttribute('data-flag-status', 'CLEAR');
    await expect(check('TJSJ').locator('[data-registry-flag="STALE"]')).toHaveAttribute('data-flag-status', 'CLEAR');
    await expect(check('TJSJ')).not.toContainText('verified.');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await registry.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: testInfo.outputPath('registry.png') });

    // A station the service holds no report for: its own Not Found, no flag value, and the table says no report.
    await row('APRS_KP4LA').getByRole('button', { name: 'Check APRS_KP4LA' }).click();
    await expect(row('APRS_KP4LA').locator('[data-registry-availability]')).toHaveText('no report');
    await expect(check('APRS_KP4LA')).toContainText('there is no report to check');
    await expect(check('APRS_KP4LA').locator('[data-registry-flag="DEW_POINT_DEPRESSION"]')).toHaveAttribute('data-flag-status', 'NOT_CHECKED');

    // The checks stand in the order they were pressed, and clearing them leaves the list as it was.
    expect(await registry.locator('[data-registry-check]').evaluateAll((els) => els.map((el) => el.getAttribute('data-registry-check')))).toEqual(['TJPS', 'TJSJ', 'APRS_KP4LA']);
    await registry.getByRole('button', { name: 'Clear the checks' }).click();
    await expect(registry.locator('[data-registry-check]')).toHaveCount(0);
    await expect(row('TJPS').locator('[data-registry-availability]')).toHaveText('not read');

    // When the service cannot be reached no flag is a value: the table says the read failed.
    await page.unroute('https://api.weather.gov/**');
    await page.route('https://api.weather.gov/**', (route) => route.abort('failed'));
    await row('TJSJ').getByRole('button', { name: 'Check TJSJ' }).click();
    await expect(row('TJSJ').locator('[data-registry-availability]')).toHaveText('read failed');
    await expect(check('TJSJ')).toContainText('The read failed');
    await expect(check('TJSJ').locator('[data-registry-flag="STALE"]')).toHaveAttribute('data-flag-status', 'NOT_CHECKED');

    // Nothing but plain GETs of the Weather Service's own addresses left the browser.
    for (const w of weather) { expect(w.method).toBe('GET'); expect(w.url).toMatch(/^https:\/\/api\.weather\.gov\/stations(\?state=PR&limit=500|\/[A-Za-z0-9_]+\/observations\/latest)$/); }
  });

  // Phase 7, P7-F: the stream and lake gauges. The expectations come from the raw frozen files (the service's own strings, times and approval labels), not from the page's code.
  const GAUGE_HEADERS = { 'access-control-allow-origin': '*' };
  const gaugeKind = (pathname) => pathname.split('/collections/')[1]?.split('/')[0];
  const serveGauges = async (page, seen = []) => {
    await page.route('https://api.waterdata.usgs.gov/**', (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const kind = gaugeKind(url.pathname);
      seen.push({ url: request.url(), method: request.method(), kind, headers: request.headers() });
      const body = { 'latest-continuous': USGS_GAUGES.latest, daily: USGS_GAUGES.daily, 'monitoring-locations': USGS_GAUGES.names }[kind];
      if (!body) return route.fulfill({ status: 500, contentType: 'text/plain', headers: GAUGE_HEADERS, body: 'unexpected request' });
      return route.fulfill({ status: 200, contentType: 'application/geo+json', headers: GAUGE_HEADERS, body: JSON.stringify(body) });
    });
  };
  const rawLatest = (id, code) => USGS_GAUGES.latest.features.map((f) => f.properties).filter((p) => p.monitoring_location_id === id && p.parameter_code === code).sort((a, b) => b.time.localeCompare(a.time))[0];
  const rawDaily = (id, code) => USGS_GAUGES.daily.features.map((f) => f.properties).filter((p) => p.monitoring_location_id === id && p.parameter_code === code).sort((a, b) => b.time.localeCompare(a.time))[0];
  const rowsOfRaw = new Set([...USGS_GAUGES.latest.features, ...USGS_GAUGES.daily.features].map((f) => `${f.properties.monitoring_location_id}-${f.properties.parameter_code}`));

  test('reads the gauges only when the button is pressed, shows each value with its approval label and no value as no value, keeps a silent gauge\'s last time, filters without a request, and sends nothing but three plain GETs to the Survey', async ({ page }, testInfo) => {
    await page.clock.setFixedTime(new Date(USGS_GAUGES.retrievedAt));
    await mockApi(page);
    const gauges = [];
    await serveCatalogue(page, []);
    await serveWeather(page, []);
    await serveGauges(page, gauges);
    await page.goto('/aguayluz?tab=environment', { waitUntil: 'networkidle' });
    const panel = page.locator('[data-gauges]');
    const row = (id, code) => panel.locator(`[data-gauge-row="${id}-${code}"]`);
    const cell = (id, code, name) => row(id, code).locator(`[data-gauge-cell="${name}"]`);

    // Opening the tab asks the Survey for nothing: the page says what pressing the button will ask, and there is no row.
    expect(gauges).toEqual([]);
    await expect(panel.locator('[data-gauges-source]')).toContainText('api.waterdata.usgs.gov');
    await expect(panel.locator('[data-gauges-source]')).toContainText('and nothing else');
    await expect(panel.locator('[data-gauge-row]')).toHaveCount(0);
    await expect(panel.locator('[data-gauges-notes]')).toContainText('Gage height is the height of the water above a reference point chosen for each gauge');

    await panel.getByRole('button', { name: 'Read the gauges' }).click();
    await expect(panel.locator('[data-gauges-count]')).toHaveText('7 of 12 gauges have a value from the last 48 h.');
    await expect(panel.locator('[data-gauges-read]')).toContainText('Read from the U.S. Geological Survey at 2026-12-30 15:01:00 UTC');
    await expect(panel.locator('[data-gauge-row]')).toHaveCount(rowsOfRaw.size);

    // Exactly three questions, all plain GETs of the Survey's own service, with no header of ours (so no preflight), no key, no cookie, and the recorded addresses.
    expect(gauges.map((g) => g.kind).sort()).toEqual(['daily', 'latest-continuous', 'monitoring-locations']);
    for (const g of gauges) {
      expect(g.method).toBe('GET');
      expect(g.url.startsWith('https://api.waterdata.usgs.gov/ogcapi/v0/collections/')).toBe(true);
      expect(Object.keys(g.headers).filter((h) => /^(authorization|cookie|x-api-key)$/i.test(h))).toEqual([]);
    }
    expect(gauges.map((g) => g.url).sort()).toEqual([USGS_GAUGES.source.urls.latest, USGS_GAUGES.source.urls.daily, USGS_GAUGES.source.urls.names].sort());
    expect(gauges.find((g) => g.kind === 'latest-continuous').url).toContain('parameter_code=00060,00065');

    // A live gauge: the service's own digits and unit, its approval label, the time, and the daily mean beside it as a different statistic.
    const live = rawLatest('USGS-50010500', '00060');
    await expect(cell('USGS-50010500', '00060', 'latest')).toContainText(`${live.value} ft³/s`);
    await expect(cell('USGS-50010500', '00060', 'latest')).toContainText('2026-12-30 14:15:00 UTC (46 min before it was read)');
    await expect(cell('USGS-50010500', '00060', 'latest').locator('[data-gauge-approval]')).toHaveText(live.approval_status);
    const daily = rawDaily('USGS-50010500', '00060');
    await expect(cell('USGS-50010500', '00060', 'daily')).toContainText(`${daily.value} ft³/s`);
    await expect(cell('USGS-50010500', '00060', 'daily')).toContainText(`mean for ${daily.time}`);
    await expect(row('USGS-50010500', '00060')).toHaveAttribute('data-gauge-state', 'REPORTING');
    await expect(cell('USGS-50010500', '00065', 'latest')).toContainText(`${rawLatest('USGS-50010500', '00065').value} ft`);

    // A gauge that stopped reporting keeps its last time and value and says only that its last reading is old.
    const silent = rawLatest('USGS-50075000', '00060');
    await expect(row('USGS-50075000', '00060')).toHaveAttribute('data-gauge-state', 'SILENT');
    await expect(cell('USGS-50075000', '00060', 'latest')).toContainText(`${silent.value} ft³/s`);
    await expect(cell('USGS-50075000', '00060', 'latest')).toContainText('2025-07-16 14:30:00 UTC');
    await expect(cell('USGS-50075000', '00060', 'state')).toHaveText('last reading older than 48 h');

    // A value the service left empty is "no value" with its own qualifier, in the latest reading and in the daily mean, and is never 0.
    expect(rawLatest('USGS-50106100', '00060').value).toBeNull();
    await expect(row('USGS-50106100', '00060')).toHaveAttribute('data-gauge-state', 'NO_VALUE');
    await expect(cell('USGS-50106100', '00060', 'latest')).toContainText('no value');
    await expect(cell('USGS-50106100', '00060', 'latest')).toContainText('qualifier: EQUIP');
    await expect(cell('USGS-50106100', '00060', 'daily')).toContainText('no value');
    await expect(cell('USGS-50106100', '00060', 'daily')).toContainText('qualifier: EQUIP');

    // The canal whose parameter has two series: the live one is the reading, the dead one (last reported in 2010) is listed beside it and is not mistaken for it.
    await expect(cell('USGS-50011000', '00060', 'latest')).toContainText('47.4 ft³/s');
    await expect(row('USGS-50011000', '00060').locator('[data-gauge-other-series]')).toContainText('69.0 ft³/s, 2010-10-01 03:45:00 UTC');

    // Filters work in the browser and ask for nothing.
    expect(gauges).toHaveLength(3);
    await panel.getByLabel('Find a gauge').fill('guajataca');
    await expect(panel.locator('[data-gauge-row]')).toHaveCount(4);
    await expect(panel.locator('[data-gauges-shown]')).toHaveText(`Showing 4 of ${rowsOfRaw.size} rows.`);
    await panel.getByLabel('Find a gauge').fill('');
    await panel.getByLabel('State').selectOption('SILENT');
    await expect(panel.locator('[data-gauge-row]')).toHaveCount(7);
    await panel.getByLabel('State').selectOption('');
    await panel.getByLabel('Find a gauge').fill('zzzz-no-such-gauge');
    await expect(panel.locator('[data-gauges-shown]')).toHaveText('No row matches.');
    await expect(panel.locator('[data-gauges-table]')).toHaveCount(0);
    await panel.getByLabel('Find a gauge').fill('');
    expect(gauges).toHaveLength(3);

    // Nothing is cut off at either width, and the table scrolls inside its own box rather than widening the page.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await panel.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: testInfo.outputPath('gauges.png') });

    // Nothing was posted, and nothing left for anywhere but the Survey's own address.
    expect(gauges.every((g) => new URL(g.url).hostname === 'api.waterdata.usgs.gov')).toBe(true);
  });

  test('shows no row and no count when the gauges cannot be read, says a 429 is not "0 gauges reporting", says what the service asked only when the browser may read it, and still shows the readings when only the daily means fail', async ({ page }) => {
    await page.clock.setFixedTime(new Date(USGS_GAUGES.retrievedAt));
    await mockApi(page);
    const gauges = [];
    await serveCatalogue(page, []);
    await serveWeather(page, []);
    await serveGauges(page, gauges);
    await page.goto('/aguayluz?tab=environment', { waitUntil: 'networkidle' });
    const panel = page.locator('[data-gauges]');
    const press = () => panel.getByRole('button', { name: /Read the gauges|Reading… \(read again\)/ }).click();

    // The service cannot be reached: no number at all.
    await page.unroute('https://api.waterdata.usgs.gov/**');
    await page.route('https://api.waterdata.usgs.gov/**', (route) => route.abort('failed'));
    await press();
    await expect(panel.locator('[data-gauges-unavailable]')).toContainText('The gauge readings could not be read.');
    await expect(panel.locator('[data-gauges-unavailable]')).toContainText('not “0 gauges reporting”');
    await expect(panel.locator('[data-gauges-count]')).toHaveCount(0);
    await expect(panel.locator('[data-gauge-row]')).toHaveCount(0);

    // A 429. A browser lets a page read Retry-After across origins only when the service exposes it, so this page says it was not told when it was not.
    const rateLimited = (headers) => async (route) => route.fulfill({ status: 429, contentType: 'application/json', headers: { ...GAUGE_HEADERS, ...headers }, body: '{}' });
    await page.unroute('https://api.waterdata.usgs.gov/**');
    await page.route('https://api.waterdata.usgs.gov/**', rateLimited({ 'retry-after': '30' }));
    await press();
    await expect(panel.locator('[data-gauges-unavailable]')).toContainText('The service says there have been too many requests.');
    await expect(panel.locator('[data-gauges-unavailable]')).toContainText('It did not say how long to wait');
    await expect(panel.locator('[data-gauges-unavailable]')).toContainText('Nothing was retried');
    await expect(panel.locator('[data-gauge-row]')).toHaveCount(0);
    await page.unroute('https://api.waterdata.usgs.gov/**');
    await page.route('https://api.waterdata.usgs.gov/**', rateLimited({ 'retry-after': '30', 'access-control-expose-headers': 'retry-after' }));
    await press();
    await expect(panel.locator('[data-gauges-unavailable]')).toContainText('It asked for 30 seconds before another request');

    // Only the daily means fail: the latest readings are shown, and the daily column says it was not read.
    await page.unroute('https://api.waterdata.usgs.gov/**');
    await page.route('https://api.waterdata.usgs.gov/**', (route) => {
      const url = new URL(route.request().url());
      const kind = gaugeKind(url.pathname);
      if (kind === 'daily') return route.fulfill({ status: 500, contentType: 'text/plain', headers: GAUGE_HEADERS, body: 'down' });
      const body = { 'latest-continuous': USGS_GAUGES.latest, 'monitoring-locations': USGS_GAUGES.names }[kind];
      return route.fulfill({ status: 200, contentType: 'application/geo+json', headers: GAUGE_HEADERS, body: JSON.stringify(body) });
    });
    await press();
    await expect(panel.locator('[data-gauges-count]')).toHaveText('7 of 12 gauges have a value from the last 48 h.');
    await expect(panel.locator('[data-gauge-cell="daily"]').first()).toContainText('daily means not read: The service answered HTTP 500');
    await expect(panel.locator('[data-gauges-read-note="daily-failed"]')).toContainText('The daily means were not read');
    await expect(panel.locator('[data-gauge-row="USGS-50010500-00060"] [data-gauge-cell="latest"]')).toContainText(`${rawLatest('USGS-50010500', '00060').value} ft³/s`);
  });
});

// Language (hub-chrome-language-v1). The Hub reads in English or Puerto Rican
// Spanish. A new visitor starts in English, the switch in the header changes
// the words and the document language together, and the choice is kept.
const LANGUAGE_ROUTES = [
  '/', '/hub', '/sources', '/programs', '/cases', '/tasks', '/gates', '/exports', '/dictionary', '/manifest', '/integrations',
  '/search', '/timeline', '/research', '/gis', '/operations', '/apps', '/project-signs', '/readiness', '/crossover',
  '/anomaly-overlap', '/transition', '/control', '/constellation', '/build-observatory', '/source-monitor', '/operator-settings',
  '/spiderweb', '/ovnis', '/aguayluz', '/moneysweep', '/skywatcher', '/centinelas',
];
const RAW_KEY = /\b(nav|layout|shared|field|value|sources|programs|cases|tasks|gates|exports|dictionary|manifest|integrations|search|timeline|research|gis|ops|appcenter|signs|readiness|crossover|overlap|transition|control|constellation|observatory|settings|workspace|module)\.[a-z_0-9]+(\.[A-Za-z_0-9]+)*\b/;

test.describe('language switch', () => {
  test('a new visitor starts in English, and the header switch changes the words and the document language and is kept', async ({ page }) => {
    await mockApi(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    const html = page.locator('html');
    await expect(html).toHaveAttribute('lang', 'en');
    const group = page.getByRole('group', { name: 'Language' });
    await expect(group.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: 'Recent Activity', level: 1 })).toBeVisible();

    // From the keyboard, as the standard requires of every control.
    await group.getByRole('button', { name: 'Español' }).focus();
    await page.keyboard.press('Enter');
    await expect(html).toHaveAttribute('lang', 'es-PR');
    await expect(page.getByRole('group', { name: 'Idioma' }).getByRole('button', { name: 'Español' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: 'Actividad reciente', level: 1 })).toBeVisible();
    await expect(page.locator('nav[aria-label="Principal"]:visible').first().locator('[aria-current="page"]')).toHaveAccessibleName('Actividad reciente');

    // The choice survives a reload, and lang is right before the app starts.
    await page.reload({ waitUntil: 'networkidle' });
    await expect(html).toHaveAttribute('lang', 'es-PR');
    await expect(page.getByRole('heading', { name: 'Actividad reciente', level: 1 })).toBeVisible();

    await page.getByRole('group', { name: 'Idioma' }).getByRole('button', { name: 'English' }).click();
    await expect(html).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { name: 'Recent Activity', level: 1 })).toBeVisible();
  });

  test('every page reads in Spanish under lang="es-PR", with no untranslated key on screen', async ({ page }) => {
    test.slow();
    await mockApi(page, {
      ...RESEARCH_HANDLERS, '/search': SEARCH_RESPONSE, '/timeline': TIMELINE_RESPONSE, '/constellation': constellationPayload,
      '/spatial/intel': SPATIAL_INTEL, '/spatial/features': SPATIAL_FEATURES,
    });
    await page.addInitScript(() => window.localStorage.setItem('fd-locale:thehub-pr', 'es-PR'));
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    for (const route of LANGUAGE_ROUTES) {
      await page.goto(route, { waitUntil: 'networkidle' });
      await expect(page.locator('html'), route).toHaveAttribute('lang', 'es-PR');
      await expect(page.getByRole('group', { name: 'Idioma' }), route).toBeVisible();
      const text = (await page.locator('main').first().innerText()).replace(/\S+\.(json|md|py|js|db|jsonl|html)\b/g, '');
      expect(text.match(RAW_KEY)?.[0] ?? null, route).toBeNull();
    }
    expect(errors).toEqual([]);
  });
});
