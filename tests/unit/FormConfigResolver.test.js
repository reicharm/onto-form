import { describe, it, expect, vi, beforeEach } from 'vitest'
import { FormConfigResolver } from '../../src/services/FormConfigResolver.js'
import { configure } from '../../src/config/ontoFormConfig.js'
import { makeFetchOk } from './helpers/mockFetch.js'

const vocabularyLoadCalls = vi.hoisted(() => [])

// ── Mock SHACLParser ──────────────────────────────────────────────────────────
const SHACL_SHAPES = {
  'http://example.org/Dataset': {
    targetClass: 'http://example.org/Dataset',
    embedded: false,
    fields: {
      'dct:title': {
        id: 'dct:title',
        type: 'langstring',
        label: { de: 'Titel (SHACL)', en: 'Title (SHACL)' },
        hint: { de: 'SHACL-Hinweis' },
        visible: true,
        order: 1
      },
      'dct:description': {
        id: 'dct:description',
        type: 'textarea',
        label: { de: 'Beschreibung' },
        hint: {},
        visible: true,
        order: 2
      },
      'dct:hidden': {
        id: 'dct:hidden',
        type: 'text',
        label: { de: 'Versteckt' },
        visible: false,
        order: 3
      }
    }
  }
}

vi.mock('../../src/services/SHACLParser.js', () => {
  class SHACLParser {
    prefixes = { ex: 'http://example.org/' }
    async parse() { return SHACL_SHAPES }
  }
  return { SHACLParser }
})

// ── Mock VocabularyLoader ─────────────────────────────────────────────────────
vi.mock('../../src/services/VocabularyLoader.js', () => {
  class VocabularyLoader {
    async load(source, fallback) {
      vocabularyLoadCalls.push({ source, fallback })
      return [
        { value: 'http://vocab.example/a', label: { de: 'Option A' } },
        { value: 'http://vocab.example/b', label: { de: 'Option B' } }
      ]
    }
  }
  return { VocabularyLoader }
})

// ── fetch mock helpers ────────────────────────────────────────────────────────

const SHACL_DUMMY = '# dummy turtle'

const UI_CONFIG = {
  version: '2.1.0',
  fields: {
    'dct:title': {
      id: 'dct:title',
      label: { de: 'Titel (UI)', fr: 'Titre (UI)' },
      hint: { de: 'UI-Hinweis', en: 'UI hint' },
      order: 10
    },
    'dcat:keyword': {
      id: 'dcat:keyword',
      type: 'text',
      label: { de: 'Schlüsselwörter' },
      visible: true,
      order: 5
    },
    'dcat:theme': {
      id: 'dcat:theme',
      type: 'multiselect',
      optionsSource: 'http://vocab.example/themes',
      visible: true,
      order: 6
    }
  },
  groups: [
    {
      id: 'basic',
      label: { de: 'Grunddaten' },
      fields: ['dct:title', 'dct:description', 'dct:hidden', 'dcat:keyword', 'nonexistent']
    }
  ]
}

describe('FormConfigResolver', () => {
  let resolver

  beforeEach(() => {
    resolver = new FormConfigResolver()
  })

  it('carries the shapes file\'s property constraints (shapeConstraints) for the exporter', async () => {
    const shapesTtl = `@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix dcat: <http://www.w3.org/ns/dcat#> .
@prefix vcard: <http://www.w3.org/2006/vcard/ns#> .
<urn:KindShape> a sh:NodeShape ; sh:targetClass vcard:Kind ;
  sh:property [ sh:path vcard:hasEmail ; sh:nodeKind sh:IRI ] .`
    global.fetch = makeFetchOk({
      '/shacl/test.ttl': shapesTtl,
      '/config/ui-config.test.json': UI_CONFIG
    })
    const result = await resolver.resolve('test')
    expect(result.shapeConstraints.shapes['urn:KindShape']).toMatchObject({
      targetClasses: ['vcard:Kind'],
      props: { 'vcard:hasEmail': { nodeKind: 'IRI', datatypes: [], classes: [], nodes: [] } },
    })
  })

  describe('merging SHACL fields with UI config', () => {
    it('UI values override SHACL values for the same field', async () => {
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': UI_CONFIG
      })
      const result = await resolver.resolve('test')
      // UI order overrides SHACL order
      expect(result.fields['dct:title'].order).toBe(10)
    })

    it('label is merged from both SHACL and UI (all languages present)', async () => {
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': UI_CONFIG
      })
      const result = await resolver.resolve('test')
      const label = result.fields['dct:title'].label
      // SHACL provides 'en', UI provides 'de' and 'fr'
      expect(label.en).toBe('Title (SHACL)')
      expect(label.de).toBe('Titel (UI)')
      expect(label.fr).toBe('Titre (UI)')
    })

    it('hint is merged from both SHACL and UI', async () => {
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': UI_CONFIG
      })
      const result = await resolver.resolve('test')
      const hint = result.fields['dct:title'].hint
      expect(hint.de).toBe('UI-Hinweis')
      expect(hint.en).toBe('UI hint')
    })

    it('field type comes from SHACL when UI does not redefine it', async () => {
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': UI_CONFIG
      })
      const result = await resolver.resolve('test')
      // dct:title type is 'langstring' from SHACL, UI config for dct:title has no `type`
      expect(result.fields['dct:title'].type).toBe('langstring')
    })
  })

  describe('UI-only fields (not in SHACL)', () => {
    it('UI-defined type and order are preserved', async () => {
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': UI_CONFIG
      })
      const result = await resolver.resolve('test')
      // dcat:keyword is in UI only (SHACL mock does not include it)
      const kw = result.fields['dcat:keyword']
      expect(kw).toBeDefined()
      expect(kw.type).toBe('text')
      expect(kw.order).toBe(5)
    })

    it('UI-only field without type gets default type text and order 999', async () => {
      const uiWithBare = {
        ...UI_CONFIG,
        fields: {
          ...UI_CONFIG.fields,
          'dcat:bareField': { id: 'dcat:bareField', label: { de: 'Bare' } }
        }
      }
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': uiWithBare
      })
      const result = await resolver.resolve('test')
      expect(result.fields['dcat:bareField'].type).toBe('text')
      expect(result.fields['dcat:bareField'].order).toBe(999)
    })
  })

  describe('groups filtering', () => {
    it('removes nonexistent field IDs from group.fields', async () => {
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': UI_CONFIG
      })
      const result = await resolver.resolve('test')
      expect(result.groups[0].fields).not.toContain('nonexistent')
    })

    it('removes fields with visible === false from group.fields', async () => {
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': UI_CONFIG
      })
      const result = await resolver.resolve('test')
      expect(result.groups[0].fields).not.toContain('dct:hidden')
    })

    it('keeps fields that exist and are visible', async () => {
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': UI_CONFIG
      })
      const result = await resolver.resolve('test')
      expect(result.groups[0].fields).toContain('dct:title')
      expect(result.groups[0].fields).toContain('dct:description')
      expect(result.groups[0].fields).toContain('dcat:keyword')
    })
  })

  describe('standard and version passthrough', () => {
    it('returns the standard that was requested', async () => {
      global.fetch = makeFetchOk({
        '/shacl/dcat-ap.ttl': SHACL_DUMMY,
        '/config/ui-config.dcat-ap.json': { ...UI_CONFIG, version: '3.0.0' }
      })
      const result = await resolver.resolve('dcat-ap')
      expect(result.standard).toBe('dcat-ap')
    })

    it('returns the version from UI config', async () => {
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': UI_CONFIG
      })
      const result = await resolver.resolve('test')
      expect(result.version).toBe('2.1.0')
    })

    it('returns the SHACL document\'s own @prefix declarations, for re-serializing data with RDFExporter', async () => {
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': UI_CONFIG
      })
      const result = await resolver.resolve('test')
      expect(result.prefixes).toEqual({ ex: 'http://example.org/' })
    })
  })

  describe('vocabulary resolution', () => {
    it('populates options for fields with optionsSource', async () => {
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': UI_CONFIG
      })
      const result = await resolver.resolve('test')
      const themeField = result.fields['dcat:theme']
      expect(themeField.options).toBeDefined()
      expect(themeField.options.length).toBeGreaterThan(0)
      expect(themeField.options[0].value).toBe('http://vocab.example/a')
    })

    it('fields without optionsSource do not get options injected', async () => {
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': UI_CONFIG
      })
      const result = await resolver.resolve('test')
      expect(result.fields['dct:title'].options).toBeUndefined()
    })

    it('does not load vocabularies twice (no duplicate options)', async () => {
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': UI_CONFIG
      })
      const result = await resolver.resolve('test')
      const themeField = result.fields['dcat:theme']
      expect(themeField.options).toEqual([
        { value: 'http://vocab.example/a', label: { de: 'Option A' } },
        { value: 'http://vocab.example/b', label: { de: 'Option B' } }
      ])
    })

    it('resolves optionsSource on sub-fields (object / distribution-editor) the same as top-level fields', async () => {
      const uiConfigWithSubFields = {
        ...UI_CONFIG,
        fields: {
          ...UI_CONFIG.fields,
          'dcat:distribution': {
            id: 'dcat:distribution',
            type: 'distribution-editor',
            visible: true,
            order: 20,
            subFields: [
              { id: 'dct:format', type: 'select', optionsSource: 'http://vocab.example/formats' }
            ]
          }
        }
      }
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': uiConfigWithSubFields
      })
      const result = await resolver.resolve('test')
      const formatSubField = result.fields['dcat:distribution'].subFields.find(sf => sf.id === 'dct:format')
      expect(formatSubField.options).toEqual([
        { value: 'http://vocab.example/a', label: { de: 'Option A' } },
        { value: 'http://vocab.example/b', label: { de: 'Option B' } }
      ])
    })

    it('resolves a root-relative optionsSource against the configured assetsBaseUrl', async () => {
      configure({ assetsBaseUrl: '/onto-form/' })
      vocabularyLoadCalls.length = 0
      const uiConfigWithLocalVocab = {
        ...UI_CONFIG,
        fields: {
          ...UI_CONFIG.fields,
          'dcat:theme': {
            ...UI_CONFIG.fields['dcat:theme'],
            optionsSource: '/vocabularies/data-theme.json',
            optionsSourceFallback: undefined
          }
        }
      }
      global.fetch = makeFetchOk({
        '/onto-form/shacl/test.ttl': SHACL_DUMMY,
        '/onto-form/config/ui-config.test.json': uiConfigWithLocalVocab
      })
      try {
        await resolver.resolve('test')
        expect(vocabularyLoadCalls).toContainEqual({
          source: '/onto-form/vocabularies/data-theme.json',
          fallback: undefined
        })
      } finally {
        configure({ assetsBaseUrl: '/' })
      }
    })

    it('leaves an already-absolute optionsSource/optionsSourceFallback untouched', async () => {
      configure({ assetsBaseUrl: '/onto-form/' })
      vocabularyLoadCalls.length = 0
      const uiConfigWithFallback = {
        ...UI_CONFIG,
        fields: {
          ...UI_CONFIG.fields,
          'dcat:theme': {
            ...UI_CONFIG.fields['dcat:theme'],
            optionsSource: 'https://publications.europa.eu/resource/authority/language.json',
            optionsSourceFallback: '/vocabularies/language.json'
          }
        }
      }
      global.fetch = makeFetchOk({
        '/onto-form/shacl/test.ttl': SHACL_DUMMY,
        '/onto-form/config/ui-config.test.json': uiConfigWithFallback
      })
      try {
        await resolver.resolve('test')
        expect(vocabularyLoadCalls).toContainEqual({
          source: 'https://publications.europa.eu/resource/authority/language.json',
          fallback: '/onto-form/vocabularies/language.json'
        })
      } finally {
        configure({ assetsBaseUrl: '/' })
      }
    })
  })

  describe('rootClass filtering', () => {
    const SHAPES_WITH_DIST = {
      'http://www.w3.org/ns/dcat#Dataset': {
        targetClass: 'http://www.w3.org/ns/dcat#Dataset',
        embedded: false,
        fields: {
          'dct:title':        { id: 'dct:title',        type: 'langstring', label: { de: 'Titel', en: 'Title' }, hint: {}, visible: true, order: 1 },
          'dcat:distribution':{ id: 'dcat:distribution', type: 'text',      label: { de: 'Dist',  en: 'Dist'  }, hint: {}, visible: true, order: 2, multiple: true }
        }
      },
      'http://www.w3.org/ns/dcat#Distribution': {
        targetClass: 'http://www.w3.org/ns/dcat#Distribution',
        embedded: false,
        fields: {
          'dcat:accessURL': { id: 'dcat:accessURL', type: 'uri',  label: { de: 'URL', en: 'URL' }, hint: {}, visible: true, order: 1 },
          'dct:title':      { id: 'dct:title',      type: 'text', label: { de: 'Titel-Dist', en: 'Title-Dist' }, hint: {}, visible: true, order: 2 }
        }
      }
    }

    it('with rootClass set: excludes fields from non-root shapes', async () => {
      vi.resetModules()
      vi.doMock('../../src/services/SHACLParser.js', () => {
        class SHACLParser { async parse() { return SHAPES_WITH_DIST } }
        return { SHACLParser }
      })
      const { FormConfigResolver: FCR } = await import('../../src/services/FormConfigResolver.js?bust=1')
      const r = new FCR()
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': { rootClass: 'dcat:Dataset', groups: [], fields: {} }
      })
      const result = await r.resolve('test')
      expect(result.fields['dct:title']).toBeDefined()
      expect(result.fields['dcat:distribution']).toBeDefined()
      expect(result.fields['dcat:accessURL']).toBeUndefined()
    })

    it('with rootClass set: dct:title comes from Dataset shape, not Distribution shape', async () => {
      vi.resetModules()
      vi.doMock('../../src/services/SHACLParser.js', () => {
        class SHACLParser { async parse() { return SHAPES_WITH_DIST } }
        return { SHACLParser }
      })
      const { FormConfigResolver: FCR } = await import('../../src/services/FormConfigResolver.js?bust=2')
      const r = new FCR()
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': { rootClass: 'dcat:Dataset', groups: [], fields: {} }
      })
      const result = await r.resolve('test')
      expect(result.fields['dct:title'].type).toBe('langstring')
    })

    it('without rootClass: all non-embedded shapes are included (backward compat)', async () => {
      vi.resetModules()
      vi.doMock('../../src/services/SHACLParser.js', () => {
        class SHACLParser { async parse() { return SHAPES_WITH_DIST } }
        return { SHACLParser }
      })
      const { FormConfigResolver: FCR } = await import('../../src/services/FormConfigResolver.js?bust=3')
      const r = new FCR()
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': { groups: [], fields: {} }
      })
      const result = await r.resolve('test')
      expect(result.fields['dcat:accessURL']).toBeDefined()
    })

    it('ignores a shape with no targetClass instead of letting it clobber a real field of the same id', async () => {
      // A SHACL-logic-only helper shape (e.g. an sh:or/sh:not composition
      // used to express conditional mandatory fields) has no sh:targetClass.
      // It must never overwrite the richer field definition that comes from
      // the shape that actually targets the root class.
      const SHAPES_WITH_HELPER = {
        ...SHAPES_WITH_DIST,
        'https://example.org/shapes#LanguageCardinalityHelper': {
          targetClass: undefined,
          embedded: false,
          fields: {
            // Same id as the real field, but a stub with none of its metadata.
            'dct:title': { id: 'dct:title', type: 'text', label: { de: 'dct:title', en: 'dct:title' }, hint: {}, visible: true, order: 999 }
          }
        }
      }
      vi.resetModules()
      vi.doMock('../../src/services/SHACLParser.js', () => {
        class SHACLParser { async parse() { return SHAPES_WITH_HELPER } }
        return { SHACLParser }
      })
      const { FormConfigResolver: FCR } = await import('../../src/services/FormConfigResolver.js?bust=4')
      const r = new FCR()
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': { rootClass: 'dcat:Dataset', groups: [], fields: {} }
      })
      const result = await r.resolve('test')
      expect(result.fields['dct:title'].type).toBe('langstring')
      expect(result.fields['dct:title'].label.de).toBe('Titel')
    })
  })

  describe('shaclSource override', () => {
    it('fetches the SHACL named by shaclSource instead of the standard itself', async () => {
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test-catalogue.json': { ...UI_CONFIG, shaclSource: 'test' }
      })
      const result = await resolver.resolve('test-catalogue')
      expect(result.fields['dct:title']).toBeDefined()
    })

    it('falls back to the standard name when shaclSource is not set', async () => {
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': UI_CONFIG
      })
      const result = await resolver.resolve('test')
      expect(result.fields['dct:title']).toBeDefined()
    })
  })

  describe('translation overrides', () => {
    it('generic field label override sets field label for that language', async () => {
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': UI_CONFIG
      })
      const result = await resolver.resolve('test', {
        translations: { de: { 'field.dct:title.label': 'Überschrift' } }
      })
      expect(result.fields['dct:title'].label.de).toBe('Überschrift')
    })

    it('standard-scoped field label takes priority over generic', async () => {
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': UI_CONFIG
      })
      const result = await resolver.resolve('test', {
        translations: {
          de: {
            'field.dct:title.label': 'Generisch',
            'test.field.dct:title.label': 'Vorrang'
          }
        }
      })
      expect(result.fields['dct:title'].label.de).toBe('Vorrang')
    })

    it('generic group label override sets group label for that language', async () => {
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': UI_CONFIG
      })
      const result = await resolver.resolve('test', {
        translations: { de: { 'group.basic.label': 'Grunddaten Übersetzt' } }
      })
      expect(result.groups[0].label.de).toBe('Grunddaten Übersetzt')
    })

    it('standard-scoped group label takes priority over generic', async () => {
      global.fetch = makeFetchOk({
        '/shacl/test.ttl': SHACL_DUMMY,
        '/config/ui-config.test.json': UI_CONFIG
      })
      const result = await resolver.resolve('test', {
        translations: {
          de: {
            'group.basic.label': 'Generisch',
            'test.group.basic.label': 'Vorrang'
          }
        }
      })
      expect(result.groups[0].label.de).toBe('Vorrang')
    })
  })

  describe('error handling', () => {
    it('rejects if SHACL fetch fails', async () => {
      global.fetch = vi.fn().mockImplementation((url) => {
        if (url.endsWith('.ttl')) {
          return Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve('') })
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve(UI_CONFIG) })
      })
      await expect(resolver.resolve('missing')).rejects.toThrow(/Failed to load SHACL/)
    })

    it('rejects if UI config fetch fails', async () => {
      global.fetch = vi.fn().mockImplementation((url) => {
        if (url.endsWith('.ttl')) {
          return Promise.resolve({ ok: true, text: () => Promise.resolve(SHACL_DUMMY) })
        }
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) })
      })
      await expect(resolver.resolve('missing')).rejects.toThrow(/Failed to load UI config/)
    })
  })
})
