import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'
import postcss from 'postcss'
import { build } from 'vite'
import { root, pkg, buildLibrary, installPackedPackage, runNode } from './helpers.js'

const EXPECTED_EXPORTS = [
  'BUILTIN_STANDARDS', 'DistributionModal', 'ExportPanel', 'FileUploader', 'FormConfigResolver', 'ImportPanel',
  'MetadataForm', 'MetadataViewer', 'OntoFormPlugin', 'OntoViewer', 'RDFExporter', 'RDFImporter',
  'SHACLValidationService', 'StandardSelector', 'ValidationReport', 'ViewConfigResolver', 'VocabularyLoader',
  'assetUrl', 'configure', 'registerCompute', 'registerTransform', 'registerValidator', 'registerVisibility', 'suggestionsStore'
]

let consumer

beforeAll(() => {
  buildLibrary()
  consumer = installPackedPackage()
})
afterAll(() => { if (consumer) fs.rmSync(consumer.dir, { recursive: true, force: true }) })

describe('package.json contract', () => {
  it('has a scoped name that matches the install instructions in the README', () => {
    expect(pkg.name).toBe('@reicharm/onto-form')
    expect(fs.readFileSync(path.join(root, 'README.md'), 'utf8')).toContain(`npm install ${pkg.name}`)
  })

  it('every entry point points to a file that exists after the build', () => {
    const targets = [pkg.main, pkg.module, pkg.types, pkg.exports['.'].import, pkg.exports['.'].require, pkg.exports['.'].types, pkg.exports['./style.css']]
    for (const t of targets) expect(fs.existsSync(path.join(root, t)), t).toBe(true)
  })

  it('lists `types` first in the exports map (TypeScript uses the first matching condition)', () => {
    expect(Object.keys(pkg.exports['.'])[0]).toBe('types')
  })

  it('declares vue as a peer dependency, not a dependency', () => {
    expect(pkg.peerDependencies.vue).toBeDefined()
    expect(pkg.dependencies?.vue).toBeUndefined()
  })

  it('ships a LICENSE that matches the declared license', () => {
    expect(pkg.license).toBe('MIT')
    expect(fs.readFileSync(path.join(root, 'LICENSE'), 'utf8')).toMatch(/^MIT License/)
  })
})

describe('the packed tarball', () => {
  const files = () => consumer.tarball.files.map(f => f.path)

  it('contains the bundles, the stylesheet, the types and the license', () => {
    for (const f of ['dist/onto-form.es.js', 'dist/onto-form.umd.cjs', 'dist/onto-form.css', 'src/index.d.ts', 'LICENSE', 'package.json']) {
      expect(files(), f).toContain(f)
    }
  })

  it('contains the SHACL shape and UI config of every bundled standard, plus the vocabularies and translations', () => {
    const shacl = fs.readdirSync(path.join(root, 'public/shacl')).filter(f => f.endsWith('.ttl'))
    const configs = fs.readdirSync(path.join(root, 'public/config')).filter(f => f.endsWith('.json'))
    expect(shacl.length).toBeGreaterThan(0)
    for (const f of shacl) expect(files()).toContain(`public/shacl/${f}`)
    for (const f of configs) expect(files()).toContain(`public/config/${f}`)
    expect(files().some(f => f.startsWith('public/vocabularies/'))).toBe(true)
    expect(files().some(f => f.startsWith('public/translations/'))).toBe(true)
  })

  it('ships no source, tests, tooling or secrets', () => {
    const unexpected = files().filter(f =>
      f.startsWith('tests/') || f.startsWith('.github/') || f.startsWith('node_modules/') ||
      /(^|\/)\.env/.test(f) || (f.startsWith('src/') && f !== 'src/index.d.ts'))
    expect(unexpected).toEqual([])
  })

  it('does not duplicate the public assets inside dist/', () => {
    expect(files().filter(f => /^dist\/(shacl|config|vocabularies|translations)\//.test(f))).toEqual([])
  })

  it('stays within a size budget (guards against accidentally bundling something huge)', () => {
    expect(consumer.tarball.size).toBeLessThan(3 * 1024 * 1024)
    expect(consumer.tarball.unpackedSize).toBeLessThan(9 * 1024 * 1024)
  })
})

describe('the built library in a plain Node process (no DOM, as in SSR)', () => {
  const probe = `
    const lib = await import('@reicharm/onto-form')
    console.log(JSON.stringify({ keys: Object.keys(lib).sort(), form: typeof lib.MetadataForm?.setup, globalsTouched: typeof window + typeof document }))
  `

  it('loads as ESM through the package exports map, with the documented API', () => {
    const out = JSON.parse(runNode(consumer.dir, ['--input-type=module', '-e', probe]))
    expect(out.keys).toEqual([...EXPECTED_EXPORTS].sort())
    expect(out.form).toBe('function')
    expect(out.globalsTouched).toBe('undefinedundefined')
  })

  it('loads as CommonJS through the package exports map', () => {
    const out = JSON.parse(runNode(consumer.dir, ['-e', `
      const lib = require('@reicharm/onto-form')
      console.log(JSON.stringify({ keys: Object.keys(lib).sort() }))`]))
    expect(out.keys).toEqual([...EXPECTED_EXPORTS].sort())
  })

  it('resolves the stylesheet subpath', () => {
    const out = runNode(consumer.dir, ['-e', `console.log(require.resolve('@reicharm/onto-form/style.css'))`]).trim()
    expect(out.endsWith('dist/onto-form.css')).toBe(true)
    expect(fs.statSync(out).size).toBeGreaterThan(1000)
  })

  it('does not bundle Vue (it is a peer dependency the host provides)', () => {
    for (const f of ['onto-form.es.js', 'onto-form.umd.cjs']) {
      const code = fs.readFileSync(path.join(consumer.pkgDir, 'dist', f), 'utf8')
      expect(code, f).not.toContain('__v_isRef')
      expect(code, f).toMatch(/["']vue["']/)
    }
  })

  it('keeps Leaflet and Geoman out of both bundles, so nothing touches `window` when the library is loaded', () => {
    for (const f of ['onto-form.es.js', 'onto-form.umd.cjs']) {
      const code = fs.readFileSync(path.join(consumer.pkgDir, 'dist', f), 'utf8')
      expect(code, f).not.toMatch(/Leaflet 1\.\d/)
      expect(fs.statSync(path.join(consumer.pkgDir, 'dist', f)).size, f).toBeLessThan(500 * 1024)
    }
    const entry = fs.readFileSync(path.join(consumer.pkgDir, 'dist/onto-form.es.js'), 'utf8')
    expect(entry).toMatch(/import\(["']leaflet["']\)/)
    expect(fs.readdirSync(path.join(consumer.pkgDir, 'dist')).filter(f => /leaflet/i.test(f) && f.endsWith('.js'))).toEqual([])
  })

  it('does not contain the demo app build (the library build must not be clobbered by `npm run build`)', () => {
    expect(fs.existsSync(path.join(consumer.pkgDir, 'dist/index.html'))).toBe(false)
    expect(fs.existsSync(path.join(consumer.pkgDir, 'dist/assets'))).toBe(false)
  })
})

describe('the packed library, used end to end like a host app would', () => {
  it('resolves a bundled standard from the shipped assets, exports it typed and reads it back', () => {
    const script = `
      import fs from 'node:fs'
      import path from 'node:path'
      import { configure, FormConfigResolver, RDFExporter, RDFImporter } from '@reicharm/onto-form'
      const assets = path.resolve('node_modules/@reicharm/onto-form/public') + '/'
      globalThis.fetch = async (url) => {
        const file = String(url).startsWith(assets) ? String(url) : null
        if (!file || !fs.existsSync(file)) return { ok: false, status: 404, text: async () => '', json: async () => ({}) }
        const text = fs.readFileSync(file, 'utf8')
        return { ok: true, text: async () => text, json: async () => JSON.parse(text) }
      }
      configure({ assetsBaseUrl: assets })
      const config = await new FormConfigResolver().resolve('dzg')
      const data = { 'dct:identifier': ['https://example.org/ds/1'], 'dcat:distribution': [{ 'dcat:accessURL': 'https://example.org/a', 'dcat:byteSize': 0 }] }
      const ttl = new RDFExporter().toTurtle(data, config)
      const back = await new RDFImporter().fromTurtle(ttl, config)
      console.log(JSON.stringify({ typed: ttl.includes('"0"^^xsd:nonNegativeInteger'), subject: ttl.includes('<https://example.org/ds/1> a dcat:Dataset'), back: back['dcat:distribution'][0]['dcat:byteSize'], fields: Object.keys(config.fields).length > 10 }))
    `
    const out = JSON.parse(runNode(consumer.dir, ['--input-type=module'], script))
    expect(out).toEqual({ typed: true, subject: true, back: 0, fields: true })
  })
})

describe('TypeScript consumers of the packed library', () => {
  const fixture = () => fs.readFileSync(path.join(root, 'tests/consumer/consumer.fixture.ts'), 'utf8')

  const modes = [
    ['Bundler', ts.ModuleResolutionKind.Bundler, ts.ModuleKind.ESNext],
    ['Node16 (ESM importer)', ts.ModuleResolutionKind.Node16, ts.ModuleKind.Node16],
    ['Node10 (classic)', ts.ModuleResolutionKind.Node10, ts.ModuleKind.ESNext]
  ]

  it.each(modes)('resolves the types from node_modules with moduleResolution %s', (_name, resolution, moduleKind) => {
    const containing = path.join(consumer.dir, 'src', 'app.ts')
    const resolved = ts.resolveModuleName(pkg.name, containing, { moduleResolution: resolution, module: moduleKind }, ts.sys)
    expect(resolved.resolvedModule?.resolvedFileName.replace(/\\/g, '/')).toMatch(/node_modules\/@reicharm\/onto-form\/src\/index\.d\.ts$/)
  })

  it.each(modes)('compiles the documented usage against the installed package with moduleResolution %s', (_name, resolution, moduleKind) => {
    fs.mkdirSync(path.join(consumer.dir, 'src'), { recursive: true })
    const file = path.join(consumer.dir, 'src', 'app.ts')
    fs.writeFileSync(file, fixture())
    const program = ts.createProgram({
      rootNames: [file],
      options: { strict: true, noEmit: true, skipLibCheck: true, target: ts.ScriptTarget.ES2022, module: moduleKind, moduleResolution: resolution, lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'], types: [] }
    })
    const messages = ts.getPreEmitDiagnostics(program).map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
    expect(messages).toEqual([])
  })
})

describe('the stylesheet does not leak into the host page', () => {
  it('has no rule that targets bare elements (body, input, h1, *, ...) outside of a class, id, attribute or :root', () => {
    const css = fs.readFileSync(path.join(consumer.pkgDir, 'dist/onto-form.css'), 'utf8')
    const offenders = []
    postcss.parse(css).walkRules(rule => {
      if (rule.parent?.type === 'atrule' && /keyframes/.test(rule.parent.name)) return
      for (const selector of rule.selectors) {
        const scoped = /[.#[]|:root/.test(selector)
        if (!scoped) offenders.push(selector)
      }
    })
    expect(offenders).toEqual([])
  })

  it('only defines custom properties on :root or an .ontoform scope', () => {
    const css = fs.readFileSync(path.join(consumer.pkgDir, 'dist/onto-form.css'), 'utf8')
    const scopes = new Set()
    postcss.parse(css).walkDecls(/^--/, decl => scopes.add(decl.parent.selector))
    for (const s of scopes) expect(s, 'custom properties defined under').toMatch(/:root|\.ontoform|\.onto-|\[data-v-/)
  })
})

describe('a Vite host application that depends on the packed library', () => {
  it('builds, and Leaflet ends up in its own lazily loaded chunk (resolved by the host, not bundled into the library)', async () => {
    const app = path.join(consumer.dir, 'app')
    fs.mkdirSync(app, { recursive: true })
    for (const dep of ['vue', 'leaflet', '@geoman-io', 'n3', 'jsonld']) {
      const target = path.join(consumer.dir, 'node_modules', dep)
      if (!fs.existsSync(target)) fs.symlinkSync(path.join(root, 'node_modules', dep), target, 'dir')
    }
    fs.writeFileSync(path.join(app, 'index.html'), '<div id="app"></div><script type="module" src="/main.js"></script>')
    fs.writeFileSync(path.join(app, 'main.js'), `
      import { createApp, h } from 'vue'
      import { MetadataForm, OntoFormPlugin, configure } from '@reicharm/onto-form'
      import '@reicharm/onto-form/style.css'
      configure({ assetsBaseUrl: '/assets/' })
      const config = { standard: 't', groups: [{ id: 'g', label: { de: 'G' }, fields: ['locn:geometry'] }],
        fields: { 'locn:geometry': { id: 'locn:geometry', type: 'map', label: { de: 'Karte' } } } }
      createApp({ render: () => h(MetadataForm, { config, lang: 'de' }) }).use(OntoFormPlugin).mount('#app')
    `)
    await build({
      root: app,
      configFile: false,
      logLevel: 'silent',
      build: { outDir: 'out', emptyOutDir: true },
      resolve: { preserveSymlinks: false }
    })
    const files = fs.readdirSync(path.join(app, 'out/assets'))
    const js = files.filter(f => f.endsWith('.js'))
    expect(js.length).toBeGreaterThanOrEqual(2)
    const withLeaflet = js.filter(f => /Leaflet 1\.\d/.test(fs.readFileSync(path.join(app, 'out/assets', f), 'utf8')))
    expect(withLeaflet).toHaveLength(1)
    const entry = js.find(f => /createApp|mount\(/.test(fs.readFileSync(path.join(app, 'out/assets', f), 'utf8')) && !withLeaflet.includes(f))
    expect(entry).toBeDefined()
    const css = files.filter(f => f.endsWith('.css')).map(f => fs.readFileSync(path.join(app, 'out/assets', f), 'utf8')).join('')
    expect(css).toContain('.leaflet-container')
    expect(css).toContain('--color-primary')
  })
})
