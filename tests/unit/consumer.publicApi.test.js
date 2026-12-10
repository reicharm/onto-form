import { describe, it, expect, vi } from 'vitest'
import fs from 'node:fs'
import { createApp, h, resolveComponent, nextTick } from 'vue'
import * as lib from '../../src/index.js'

// What a host application can rely on when it imports the library entry point.
// Removing or renaming anything here is a breaking change for consumers.

const COMPONENTS = ['DistributionModal', 'ExportPanel', 'ImportPanel', 'MetadataForm', 'MetadataViewer', 'OntoViewer', 'StandardSelector', 'ValidationReport']
const CLASSES = ['FileUploader', 'FormConfigResolver', 'RDFExporter', 'RDFImporter', 'SHACLValidationService', 'ViewConfigResolver', 'VocabularyLoader']
const FUNCTIONS = ['assetUrl', 'configure', 'registerCompute', 'registerTransform', 'registerValidator', 'registerVisibility']

describe('public API surface', () => {
  it('exports exactly the documented names', () => {
    expect(Object.keys(lib).sort()).toEqual(
      [...COMPONENTS, ...CLASSES, ...FUNCTIONS, 'BUILTIN_STANDARDS', 'OntoFormPlugin', 'suggestionsStore'].sort()
    )
  })

  it.each(COMPONENTS)('%s is a Vue component', (name) => {
    const c = lib[name]
    expect(typeof c).toBe('object')
    expect(typeof (c.setup || c.render)).toBe('function')
  })

  it.each(CLASSES)('%s can be instantiated without arguments', (name) => {
    expect(() => new lib[name]()).not.toThrow()
  })

  it.each(FUNCTIONS)('%s is a function', (name) => {
    expect(typeof lib[name]).toBe('function')
  })

  it('BUILTIN_STANDARDS lists standards whose assets ship with the package', () => {
    expect(lib.BUILTIN_STANDARDS.length).toBeGreaterThan(0)
    for (const { id, label } of lib.BUILTIN_STANDARDS) {
      expect(typeof label).toBe('string')
      expect(fs.existsSync(`public/shacl/${id}.ttl`) || fs.existsSync(`public/config/ui-config.${id}.json`), id).toBe(true)
      expect(fs.existsSync(`public/config/ui-config.${id}.json`), `ui-config for ${id}`).toBe(true)
    }
  })
})

describe('suggestionsStore (documented for embedding apps, so it must be importable)', () => {
  it('takes suggestions from the host and returns them before saved ones', () => {
    lib.suggestionsStore.setUserContext({ 'dct:publisher': [{ 'foaf:name': 'Stadt Wien' }] })
    expect(lib.suggestionsStore.get('dct:publisher')[0]).toEqual({ 'foaf:name': 'Stadt Wien' })
    lib.suggestionsStore.setUserContext(null)
    expect(lib.suggestionsStore.get('dct:publisher')).toEqual([])
  })

  it('saves and clears values', () => {
    lib.suggestionsStore.clear('dct:title')
    lib.suggestionsStore.save('dct:title', 'Gespeichert')
    expect(lib.suggestionsStore.get('dct:title')).toContain('Gespeichert')
    lib.suggestionsStore.clear('dct:title')
    expect(lib.suggestionsStore.get('dct:title')).toEqual([])
  })
})

describe('OntoFormPlugin', () => {
  const config = { standard: 't', groups: [{ id: 'g', label: { de: 'G' }, fields: ['dct:title'] }], fields: { 'dct:title': { id: 'dct:title', type: 'text', label: { de: 'Titel' } } } }

  it('registers MetadataForm and OntoViewer globally, so hosts can use them without importing', async () => {
    const app = createApp({ render: () => h(resolveComponent('MetadataForm'), { config, lang: 'de' }) })
    app.use(lib.OntoFormPlugin)
    expect(app.component('MetadataForm')).toBe(lib.MetadataForm)
    expect(app.component('OntoViewer')).toBe(lib.OntoViewer)
    const el = document.createElement('div')
    app.mount(el)
    await nextTick()
    expect(el.querySelector('input#dct\\:title')).not.toBeNull()
    app.unmount()
  })

  it('can be installed on several apps and twice on the same app', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (let i = 0; i < 2; i++) createApp({}).use(lib.OntoFormPlugin)
    const app = createApp({})
    app.use(lib.OntoFormPlugin)
    app.use(lib.OntoFormPlugin)
    expect(app.component('MetadataForm')).toBe(lib.MetadataForm)
    warn.mockRestore()
  })

  it('does not register the sub-components globally (no name collisions with host components)', () => {
    const app = createApp({})
    app.use(lib.OntoFormPlugin)
    for (const name of ['ExportPanel', 'ImportPanel', 'StandardSelector', 'ValidationReport']) {
      expect(app.component(name), name).toBeUndefined()
    }
  })
})
