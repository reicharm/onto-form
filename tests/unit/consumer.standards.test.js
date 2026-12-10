import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { mount, flushPromises } from '@vue/test-utils'
import { Parser } from 'n3'
import jsonld from 'jsonld'
import { FormConfigResolver } from '../../src/services/FormConfigResolver.js'
import { ViewConfigResolver } from '../../src/services/ViewConfigResolver.js'
import { RDFExporter } from '../../src/services/RDFExporter.js'
import { RDFImporter } from '../../src/services/RDFImporter.js'
import { fieldComponentMap } from '../../src/config/fieldComponentMap.js'
import { fieldValidators } from '../../src/config/fieldValidators.js'
import { fieldComputeFns } from '../../src/config/fieldComputes.js'
import { fieldTransforms } from '../../src/config/fieldTransforms.js'
import { fieldVisibilityFns } from '../../src/config/fieldVisibility.js'
import { idGenerators } from '../../src/config/idGenerators.js'
import MetadataForm from '../../src/components/MetadataForm.vue'
import MetadataViewer from '../../src/components/MetadataViewer.vue'
import { bundledStandards, readUiConfig, installDiskFetch, sampleFormData, walkFields } from './helpers/standards.js'

// Every standard that ships with the package must work end to end for a host
// that just selects it: resolve, render, export and read back.

const KNOWN_TYPES = new Set([...Object.keys(fieldComponentMap), 'object', 'distribution-editor'])
const exporter = new RDFExporter()
const importer = new RDFImporter()

afterEach(() => vi.restoreAllMocks())

describe.each(bundledStandards())('bundled standard "%s"', (id) => {
  let config
  let sample

  beforeAll(async () => {
    installDiskFetch()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    config = await new FormConfigResolver().resolve(id)
    sample = sampleFormData(config)
  })

  describe('configuration', () => {
    it('resolves without vocabulary warnings (offline, using the shipped fallbacks)', () => {
      expect(config.vocabWarnings).toEqual([])
      expect(config.groups.length).toBeGreaterThan(0)
      expect(Object.keys(config.fields).length).toBeGreaterThan(0)
    })

    it('every field a group lists exists in the resolved config (a typo would silently hide the field)', () => {
      const raw = readUiConfig(id)
      const missing = (raw.groups || []).flatMap(g => g.fields.filter(f => !config.fields[f]).map(f => `${g.id}: ${f}`))
      expect(missing).toEqual([])
    })

    it('uses only field types the library can render', () => {
      const unknown = [...walkFields(config.fields)].filter(([, f]) => !KNOWN_TYPES.has(f.type)).map(([p, f]) => `${p}: ${f.type}`)
      expect(unknown).toEqual([])
    })

    it('references only validators, computes, transforms, id generators and visibility functions that exist', () => {
      const problems = []
      const registry = { validate: fieldValidators, compute: fieldComputeFns, transform: fieldTransforms, visibleIf: fieldVisibilityFns, requiredIf: fieldVisibilityFns, generate: idGenerators }
      for (const [p, f] of walkFields(config.fields)) {
        for (const [key, reg] of Object.entries(registry)) {
          if (f[key] && !reg[f[key]]) problems.push(`${p}: ${key} "${f[key]}"`)
        }
      }
      expect(problems).toEqual([])
    })

    it('every selection field has options, and every number field knows its datatype', () => {
      const problems = []
      for (const [p, f] of walkFields(config.fields)) {
        if (['select', 'multiselect', 'searchselect'].includes(f.type) && !f.options?.length) problems.push(`${p}: no options`)
        if (f.type === 'number' && !f.datatype) problems.push(`${p}: number without datatype`)
      }
      expect(problems).toEqual([])
    })

    it('field ids are prefixed names that the document prefixes or the built-in table can expand', () => {
      const known = { ...config.prefixes, rdf: 1 }
      const bad = [...walkFields(config.fields)].map(([, f]) => f.id).filter(fid => !/^[A-Za-z][\w-]*:[^\s:<>]+$/.test(fid) || !(fid.split(':')[0] in known || ['dct', 'dcat', 'foaf', 'vcard', 'skos', 'odrl', 'locn', 'dcatap', 'dcatapatdmp', 'adms', 'prov', 'spdx', 'time', 'eli'].includes(fid.split(':')[0])))
      expect([...new Set(bad)]).toEqual([])
    })
  })

  describe('rendering', () => {
    const problems = (spies) => spies.flatMap(s => s.mock.calls.map(c => String(c[0]))).filter(m => /Vue warn/.test(m))

    it.each([['single page', false], ['wizard', true]])('mounts in %s mode with empty data, without Vue warnings', async (_n, wizard) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const w = mount(MetadataForm, { props: { config, lang: 'de', modelValue: {}, wizard } })
      await flushPromises()
      expect(w.findAll('.field-wrapper, .field').length).toBeGreaterThan(0)
      expect(problems([warn, error])).toEqual([])
      w.unmount()
    })

    it('mounts with a value in every field (all field types, nested objects, distributions), without Vue warnings', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const w = mount(MetadataForm, { props: { config, lang: 'en', modelValue: sample, wizard: false } })
      await flushPromises()
      expect(problems([warn, error])).toEqual([])
      w.unmount()
    })

    it('MetadataViewer shows data for the standard without Vue warnings', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const w = mount(MetadataViewer, { props: { config, modelValue: sample, lang: 'de' } })
      await flushPromises()
      expect(w.text().length).toBeGreaterThan(0)
      expect(problems([warn, error])).toEqual([])
    })

    it('the read-only view config resolves when the standard ships one, or falls back to the form groups', async () => {
      const view = await new ViewConfigResolver().resolve(id)
      expect(view.sections.length).toBeGreaterThan(0)
      expect(Object.keys(view.fields).length).toBeGreaterThan(0)
    })
  })

  describe('export and import of a document that fills every field', () => {
    const exportOf = {
      jsonld: () => exporter.toJSONLD(sample, config),
      turtle: () => exporter.toTurtle(sample, config),
      rdfxml: () => exporter.toRDFXML(sample, config)
    }
    const importOf = {
      jsonld: (t) => importer.fromJSONLD(t, config),
      turtle: (t) => importer.fromTurtle(t, config),
      rdfxml: (t) => importer.fromRDFXML(t, config)
    }

    it('JSON-LD expands with every predicate an absolute IRI (no undeclared prefix)', async () => {
      const expanded = await jsonld.expand(JSON.parse(exportOf.jsonld()))
      const predicates = Object.keys(expanded[0]).filter(k => !k.startsWith('@'))
      expect(predicates.filter(p => !/^https?:\/\//.test(p))).toEqual([])
    })

    it('Turtle is accepted by an independent parser', () => {
      expect(() => new Parser().parse(exportOf.turtle())).not.toThrow()
    })

    it('RDF/XML is well-formed with every prefix declared', () => {
      const doc = new DOMParser().parseFromString(exportOf.rdfxml(), 'application/xml')
      expect(doc.getElementsByTagName('parsererror')[0]?.textContent).toBeUndefined()
    })

    it.each(['jsonld', 'turtle', 'rdfxml'])('%s: every field comes back unchanged', async (format) => {
      const imported = await importOf[format](exportOf[format]())
      const differing = Object.keys(sample).filter(k => JSON.stringify(imported[k]) !== JSON.stringify(sample[k]))
      expect(Object.fromEntries(differing.map(k => [k, { sample: sample[k], imported: imported[k] }]))).toEqual({})
    })
  })
})

describe('assets referenced by the package', () => {
  const root = path.resolve(__dirname, '../..')
  const exists = (rel) => fs.existsSync(path.join(root, 'public', rel.replace(/^\//, '')))
  const isLocal = (v) => typeof v === 'string' && !/^[a-z][a-z0-9+.-]*:\/\//i.test(v)

  it('every optionsSource and optionsSourceFallback in a bundled UI config points to a file that ships', () => {
    const missing = []
    for (const id of bundledStandards()) {
      for (const [p, f] of walkFields(readUiConfig(id).fields || {})) {
        for (const key of ['optionsSource', 'optionsSourceFallback']) {
          if (isLocal(f[key]) && !exists(f[key])) missing.push(`${id} > ${p}: ${key} ${f[key]}`)
        }
      }
    }
    expect(missing).toEqual([])
  })

  it('every asset path the source code loads (assetUrl("…")) exists in public/', () => {
    const files = []
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach(e => {
      const full = path.join(dir, e.name)
      if (e.isDirectory()) walk(full)
      else if (/\.(js|vue)$/.test(e.name)) files.push(full)
    })
    walk(path.join(root, 'src'))
    const missing = []
    for (const file of files) {
      for (const m of fs.readFileSync(file, 'utf8').matchAll(/assetUrl\(\s*['"`]([^'"`$]+)['"`]\s*\)/g)) {
        if (!exists(m[1])) missing.push(`${path.relative(root, file)}: ${m[1]}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('both UI languages have a translation file', () => {
    expect(exists('translations/de.json')).toBe(true)
    expect(exists('translations/en.json')).toBe(true)
  })
})
