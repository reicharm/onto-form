import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, h } from 'vue'
import { configure, assetUrl, FormConfigResolver, MetadataForm } from '../../src/index.js'
import { validateForm } from '../../src/composables/useValidation.js'
import { fieldValidators } from '../../src/config/fieldValidators.js'
import { fieldVisibilityFns } from '../../src/config/fieldVisibility.js'
import { fieldTransforms } from '../../src/config/fieldTransforms.js'
import { fieldComputeFns } from '../../src/config/fieldComputes.js'
import { installDiskFetch } from './helpers/standards.js'

// How a host application configures the library, and what it gets back when it
// configures it wrongly or the network misbehaves.

afterEach(() => { configure({ assetsBaseUrl: '/' }); vi.restoreAllMocks() })

describe('configure({ extend }) — registered before the first render', () => {
  it('makes validators, computes, transforms and visibility functions available as soon as configure() returns', () => {
    configure({
      extend: {
        validators: { hostSyncValidator: () => ['bad'] },
        computes: { hostSyncCompute: () => 'x' },
        transforms: { hostSyncTransform: { display: s => s, encode: d => d } },
        visibility: { hostSyncVisible: () => false }
      }
    })
    expect(fieldValidators.hostSyncValidator).toBeTypeOf('function')
    expect(fieldComputeFns.hostSyncCompute).toBeTypeOf('function')
    expect(fieldTransforms.hostSyncTransform).toBeTypeOf('object')
    expect(fieldVisibilityFns.hostSyncVisible).toBeTypeOf('function')
  })

  it('applies a custom visibleIf / requiredIf / validator in the very first render after configure()', () => {
    configure({
      extend: {
        validators: { hostFirstRenderValidator: (v) => (v === 'bad' ? ['Nope'] : []) },
        visibility: { hostHidden: () => false, hostRequired: () => true }
      }
    })
    const config = {
      standard: 't',
      groups: [{ id: 'g', label: { de: 'G' }, fields: ['a:hidden', 'a:required', 'a:checked'] }],
      fields: {
        'a:hidden': { id: 'a:hidden', type: 'text', label: { de: 'Versteckt' }, visibleIf: 'hostHidden' },
        'a:required': { id: 'a:required', type: 'text', label: { de: 'Pflicht' }, requiredIf: 'hostRequired' },
        'a:checked': { id: 'a:checked', type: 'text', label: { de: 'Geprüft' }, validate: 'hostFirstRenderValidator' }
      }
    }
    const w = mount(MetadataForm, { props: { config, lang: 'de', modelValue: { 'a:checked': 'bad' } } })
    expect(w.find('input[id="a:hidden"]').exists()).toBe(false)
    expect(w.find('input[id="a:required"]').exists()).toBe(true)
    expect(Object.keys(validateForm(config, { 'a:checked': 'bad' }, 'de')).sort()).toEqual(['a:checked', 'a:required'])
  })

  it('does not replace a built-in function of the same name', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const builtin = fieldValidators.isEmail
    configure({ extend: { validators: { isEmail: () => ['replaced'] } } })
    expect(fieldValidators.isEmail).toBe(builtin)
  })
})

describe('assetsBaseUrl', () => {
  it.each([
    ['/ontoform-assets', '/ontoform-assets/shacl/x.ttl'],
    ['/ontoform-assets/', '/ontoform-assets/shacl/x.ttl'],
    ['https://cdn.example.com/onto', 'https://cdn.example.com/onto/shacl/x.ttl'],
    ['./assets', './assets/shacl/x.ttl'],
    ['//cdn.example.com/onto/', '//cdn.example.com/onto/shacl/x.ttl'],
    ['', '/shacl/x.ttl']
  ])('base %j → %s', (base, expected) => {
    configure({ assetsBaseUrl: base })
    expect(assetUrl('shacl/x.ttl')).toBe(expected)
    expect(assetUrl('/shacl/x.ttl')).toBe(expected)
  })

  it('leaves absolute URLs in a config (e.g. an external vocabulary) untouched', () => {
    configure({ assetsBaseUrl: '/base/' })
    expect(assetUrl('https://publications.europa.eu/x.json')).toBe('https://publications.europa.eu/x.json')
    expect(assetUrl('//other.example/x.json')).toBe('//other.example/x.json')
  })

  it('keeps the base when configure() is called again without one, or with null / undefined', () => {
    configure({ assetsBaseUrl: '/kept/' })
    configure({ extend: {} })
    configure({ assetsBaseUrl: undefined })
    configure({ assetsBaseUrl: null })
    configure()
    expect(assetUrl('a')).toBe('/kept/a')
  })

  it('FormConfigResolver loads the SHACL shape and UI config from the configured base', async () => {
    installDiskFetch()
    const real = global.fetch
    const urls = []
    global.fetch = async (url) => { urls.push(String(url)); return real(String(url).replace('/host-assets/', '/')) }
    configure({ assetsBaseUrl: '/host-assets' })
    await new FormConfigResolver().resolve('dzg')
    expect(urls).toContain('/host-assets/config/ui-config.dzg.json')
    expect(urls).toContain('/host-assets/shacl/dzg.ttl')
    expect(urls.filter(u => !u.startsWith('/host-assets/') && !/^https?:/.test(u))).toEqual([])
  })
})

describe('FormConfigResolver when things go wrong', () => {
  it('rejects with the standard in the message when it does not exist', async () => {
    installDiskFetch()
    await expect(new FormConfigResolver().resolve('no-such-standard')).rejects.toThrow(/no-such-standard/)
  })

  it('rejects (instead of hanging) when the network is down', async () => {
    global.fetch = async () => { throw new TypeError('Failed to fetch') }
    await expect(new FormConfigResolver().resolve('dzg')).rejects.toThrow(/Failed to fetch/)
  })

  it('rejects when the UI config is not valid JSON', async () => {
    global.fetch = async (url) => String(url).includes('ui-config')
      ? { ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <') }, text: async () => '<html>' }
      : { ok: true, status: 200, text: async () => '' }
    await expect(new FormConfigResolver().resolve('dzg')).rejects.toThrow(/Unexpected token/)
  })

  it('rejects when the SHACL shape the UI config points to is missing', async () => {
    const real = (installDiskFetch(), global.fetch)
    global.fetch = async (url) => String(url).includes('/shacl/') ? { ok: false, status: 404, text: async () => '' } : real(url)
    await expect(new FormConfigResolver().resolve('dzg')).rejects.toThrow(/SHACL/)
  })

  it('still resolves when only a vocabulary is unreachable, and reports it', async () => {
    installDiskFetch()
    const real = global.fetch
    global.fetch = async (url) => String(url).includes('/vocabularies/') ? { ok: false, status: 503, text: async () => '', json: async () => ({}) } : real(url)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const config = await new FormConfigResolver().resolve('dcat-ap-at')
    expect(config.groups.length).toBeGreaterThan(0)
    expect(config.vocabWarnings.length).toBeGreaterThan(0)
  })
})
