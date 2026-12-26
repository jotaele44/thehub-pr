import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { designRoot, pkgRoot } from '../scripts/sources.mjs'

// Work only in disposable copies; never mutate the tracked source or shared
// dist, because other tests and release prepack can run concurrently.
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'fd-release-evidence-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const design = join(root, 'federation-design')
  const pkg = join(design, 'packages', 'react')
  mkdirSync(pkg, { recursive: true })
  for (const dir of ['styles', 'tokens']) cpSync(join(designRoot, dir), join(design, dir), { recursive: true })
  mkdirSync(join(design, 'test-harness'))
  cpSync(join(designRoot, 'test-harness', 'test-harness.contract.json'), join(design, 'test-harness', 'test-harness.contract.json'))
  for (const file of ['package.json', 'api-snapshot.json', 'scripts', 'src']) {
    cpSync(join(pkgRoot, file), join(pkg, file), { recursive: true })
  }
  const run = (name) => spawnSync(process.execPath, [join(pkg, 'scripts', name + '.mjs')], { encoding: 'utf8' })
  return { pkg, dist: join(pkg, 'dist'), run }
}

function passed(result) {
  assert.equal(result.status, 0, result.stderr || result.stdout)
}

function failed(result, diagnostic) {
  assert.equal(result.status, 1, result.stderr || result.stdout)
  assert.match(result.stderr, diagnostic)
}

function editManifest(dist, edit) {
  const path = join(dist, 'release-manifest.json')
  const data = JSON.parse(readFileSync(path, 'utf8'))
  edit(data)
  writeFileSync(path, JSON.stringify(data))
}

test('release verifier admits clean source and complete canonical dist', (t) => {
  const { run } = fixture(t)
  passed(run('verify'))
  passed(run('prepack'))
  passed(run('verify'))
})

test('release verifier rejects missing manifest in built dist', (t) => {
  const { run, dist } = fixture(t)
  passed(run('prepack'))
  rmSync(join(dist, 'release-manifest.json'))
  failed(run('verify'), /built dist is missing release-manifest/)
})

test('release verifier rejects omitted canonical source hash', (t) => {
  const { run, dist } = fixture(t)
  passed(run('prepack'))
  editManifest(dist, (data) => { delete data.sourceSha256['styles/overlay.css'] })
  failed(run('verify'), /source missing from inventory: styles\/overlay.css/)
})

test('release verifier rejects extra source hash without reading its path', (t) => {
  const { run, dist } = fixture(t)
  passed(run('prepack'))
  editManifest(dist, (data) => { data.sourceSha256['../extra'] = 'x' })
  failed(run('verify'), /unexpected source: \.\.\/extra/)
})

test('release verifier rejects changed canonical source hash', (t) => {
  const { run, dist } = fixture(t)
  passed(run('prepack'))
  editManifest(dist, (data) => { data.sourceSha256['styles/overlay.css'] = '0'.repeat(64) })
  failed(run('verify'), /source hash mismatch: styles\/overlay.css/)
})

test('release verifier rejects manifest token-version mismatch', (t) => {
  const { run, dist } = fixture(t)
  passed(run('prepack'))
  editManifest(dist, (data) => { data.tokenVersion = '0.0.0' })
  failed(run('verify'), /release manifest token version differs/)
})

test('release verifier rejects built CSS differing from canonical inputs', (t) => {
  const { run, dist } = fixture(t)
  passed(run('prepack'))
  const path = join(dist, 'federation.css')
  writeFileSync(path, readFileSync(path, 'utf8') + '\n/* altered */\n')
  failed(run('verify'), /built dist bytes differ from canonical source: federation\.css/)
})

test('release verifier rejects mutated copied assets and missing bundle', (t) => {
  const { run, dist } = fixture(t)
  passed(run('prepack'))
  for (const file of ['shadcn-bridge.css', 'federation.tokens.json', 'federation.tokens.schema.json', 'test-harness.contract.json']) {
    const path = join(dist, file)
    const original = readFileSync(path)
    writeFileSync(path, Buffer.concat([original, Buffer.from('\n')]))
    failed(run('verify'), /built dist bytes differ from canonical source:/)
    writeFileSync(path, original)
  }
  rmSync(join(dist, 'federation.css'))
  failed(run('verify'), /built dist file missing: federation\.css/)
})

test('release verifier rejects untracked dist content that npm would pack', (t) => {
  const { run, dist } = fixture(t)
  passed(run('prepack'))
  const extra = join(dist, 'unverified.txt')
  writeFileSync(extra, 'unexpected')
  failed(run('verify'), /built dist unexpected entry: unverified\.txt/)
  rmSync(extra)
  const expected = join(dist, 'federation.css')
  rmSync(expected)
  mkdirSync(expected)
  const result = run('verify')
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /built dist entry is not a regular file: federation\.css/)
})


test('release verifier inventories regular non-JS source and rejects postpack insertion', (t) => {
  const { run, pkg, dist } = fixture(t)
  passed(run('prepack'))
  const path = join(pkg, 'src', 'asset.json')
  writeFileSync(path, '{"asset":true}')
  failed(run('verify'), /source missing from inventory:.*asset\.json/)
  passed(run('prepack'))
  passed(run('verify'))
  const data = JSON.parse(readFileSync(join(dist, 'release-manifest.json')))
  assert.ok(Object.keys(data.sourceSha256).some(key => key.endsWith('/src/asset.json')))
})

test('release source inventory rejects symlinks before packing', (t) => {
  const { run, pkg } = fixture(t)
  symlinkSync(join(pkg, 'src', 'index.jsx'), join(pkg, 'src', 'alias.jsx'))
  failed(run('prepack'), /release source is not a regular file/)
  failed(run('verify'), /release source is not a regular file/)
})

test('release verifier rejects inventory that npm would exclude', (t) => {
  const { run, pkg } = fixture(t)
  writeFileSync(join(pkg, 'src', '.npmignore'), 'ignored.json\n')
  writeFileSync(join(pkg, 'src', 'ignored.json'), '{}')
  passed(run('prepack'))
  failed(run('verify'), /npm pack excludes inventoried source: src\//)
})

test('release verifier rejects symlinked canonical stylesheet input', (t) => {
  const { run, pkg } = fixture(t)
  const file = join(pkg, '..', '..', 'styles', 'foundation.css')
  const content = readFileSync(file)
  rmSync(file)
  const target = join(pkg, '..', '..', 'styles', 'backing.css')
  writeFileSync(target, content)
  symlinkSync(target, file)
  failed(run('prepack'), /release input is not a regular file/)
  failed(run('verify'), /release input is not a regular file/)
})
