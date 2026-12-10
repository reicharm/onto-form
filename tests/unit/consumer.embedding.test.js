import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { MetadataForm, MetadataViewer, OntoViewer } from '../../src/index.js'

// MetadataForm / the viewers as an embedding application uses them: through
// v-model and props, with whatever data and config the host throws at them.

const config = (extra = {}) => ({
  standard: 't',
  groups: [{ id: 'main', label: { de: 'Allgemein', en: 'General' }, fields: ['dct:title', 'dct:description'] }],
  fields: {
    'dct:title': { id: 'dct:title', type: 'text', required: true, label: { de: 'Titel', en: 'Title' } },
    'dct:description': { id: 'dct:description', type: 'text', label: { de: 'Beschreibung', en: 'Description' } }
  },
  ...extra
})
const mountForm = (props = {}) => mount(MetadataForm, { props: { config: config(), lang: 'de', modelValue: {}, ...props } })
const titleInput = (w) => w.find('input[id="dct:title"]')

describe('v-model', () => {
  it('renders with an empty, undefined or null model without throwing', () => {
    for (const modelValue of [{}, undefined, null]) {
      expect(() => mountForm({ modelValue })).not.toThrow()
    }
  })

  it('emits a new object with the edited value and does not mutate the host\'s object', async () => {
    const model = { 'dct:description': 'keep' }
    const w = mountForm({ modelValue: model })
    await titleInput(w).setValue('Neuer Titel')
    expect(w.emitted('update:modelValue').at(-1)[0]).toEqual({ 'dct:description': 'keep', 'dct:title': 'Neuer Titel' })
    expect(model).toEqual({ 'dct:description': 'keep' })
  })

  it('works with a frozen model (e.g. from an immutable store)', async () => {
    const w = mountForm({ modelValue: Object.freeze({ 'dct:title': 'a' }) })
    await expect(titleInput(w).setValue('b')).resolves.not.toThrow()
    expect(w.emitted('update:modelValue').at(-1)[0]['dct:title']).toBe('b')
  })

  it('shows a model change made by the host', async () => {
    const w = mountForm({ modelValue: { 'dct:title': 'eins' } })
    expect(titleInput(w).element.value).toBe('eins')
    await w.setProps({ modelValue: { 'dct:title': 'zwei' } })
    expect(titleInput(w).element.value).toBe('zwei')
  })

  it('keeps two instances on one page independent', async () => {
    const a = mountForm({ modelValue: { 'dct:title': 'A' } })
    const b = mountForm({ modelValue: { 'dct:title': 'B' } })
    await titleInput(a).setValue('A2')
    expect(titleInput(b).element.value).toBe('B')
    expect(b.emitted('update:modelValue')).toBeUndefined()
  })
})

describe('config and language handed in by the host', () => {
  it('renders without crashing for an empty or missing config', () => {
    for (const c of [undefined, null, {}, { groups: [], fields: {} }, { standard: 't' }]) {
      expect(() => mountForm({ config: c })).not.toThrow()
    }
  })

  it('ignores a group that lists a field the config does not define', () => {
    const c = config()
    c.groups[0].fields.push('does:notExist')
    const w = mountForm({ config: c })
    expect(titleInput(w).exists()).toBe(true)
  })

  it('switches the language when the host changes it', async () => {
    const w = mountForm({ lang: 'de' })
    expect(w.text()).toContain('Titel')
    await w.setProps({ lang: 'en' })
    expect(w.text()).toContain('Title')
    expect(w.text()).not.toContain('Titel')
  })

  it('falls back to a defined language (and never prints "undefined") for a language it has no text for', () => {
    const w = mountForm({ lang: 'fr' })
    expect(w.text()).not.toContain('undefined')
    expect(w.text()).toMatch(/Title|Titel/)
  })

  it('shows only the first step in wizard mode and lets the host switch wizard on and off', async () => {
    const c = config()
    c.groups.push({ id: 'second', label: { de: 'Zweite Gruppe' }, fields: [] })
    const w = mountForm({ config: c, wizard: true })
    expect(w.text()).not.toContain('Zweite Gruppe\n')
    await w.setProps({ wizard: false })
    expect(titleInput(w).exists()).toBe(true)
  })
})

describe('export', () => {
  it('does not emit export while a required field is empty, and emits once it is filled', async () => {
    const w = mountForm({ modelValue: {} })
    expect(w.find('.btn-export').attributes('disabled')).toBeDefined()
    await w.find('.btn-export').trigger('click')
    expect(w.emitted('export')).toBeUndefined()
    await w.setProps({ modelValue: { 'dct:title': 'Titel' } })
    expect(w.find('.btn-export').attributes('disabled')).toBeUndefined()
    await w.find('.btn-export').trigger('click')
    expect(w.emitted('export')[0][0]).toEqual({ draft: false })
  })
})

// Documents shown to the user can come from imports or third-party catalogues.
describe('hostile values in the data', () => {
  const XSS = '<img src=x onerror="window.__pwned=1">'
  const JS = 'javascript:window.__pwned=1'

  const wizardSummaryConfig = () => ({
    standard: 't',
    groups: [{ id: 'g', label: { de: 'G' }, fields: ['a:text', 'a:lang', 'a:select', 'a:multi', 'a:uri', 'a:date', 'a:dist', 'a:obj'] }],
    fields: {
      'a:text': { id: 'a:text', type: 'text', label: { de: 'Text' } },
      'a:lang': { id: 'a:lang', type: 'langstring', label: { de: 'Lang' } },
      'a:select': { id: 'a:select', type: 'select', label: { de: 'Sel' }, options: [{ value: 'x', label: { de: XSS } }] },
      'a:multi': { id: 'a:multi', type: 'multiselect', label: { de: 'Multi' }, options: [{ value: 'x', label: { de: XSS } }] },
      'a:uri': { id: 'a:uri', type: 'uri', label: { de: 'Uri' } },
      'a:date': { id: 'a:date', type: 'date', label: { de: 'Date' } },
      'a:dist': { id: 'a:dist', type: 'distribution-editor', label: { de: 'Dist' }, subFields: [] },
      'a:obj': { id: 'a:obj', type: 'object', label: { de: 'Obj' }, subFields: [{ id: 'a:name', type: 'text', label: { de: XSS } }] }
    }
  })
  const hostileData = () => ({
    'a:text': XSS,
    'a:lang': { de: XSS, [XSS]: 'x' },
    'a:select': 'x',
    'a:multi': ['x', XSS],
    'a:uri': JS,
    'a:date': XSS,
    'a:dist': [{ 'dcat:accessURL': JS, 'dct:title': XSS }],
    'a:obj': { 'a:name': XSS }
  })

  async function summaryOf(data) {
    const w = mount(MetadataForm, { props: { config: wizardSummaryConfig(), lang: 'de', wizard: true, modelValue: data } })
    await w.find('.wizard-nav .btn-export').trigger('click')
    await flushPromises()
    return w
  }

  it('the wizard summary shows markup and script URLs as text, never as live HTML or links', async () => {
    const w = await summaryOf(hostileData())
    const summary = w.find('.summary-view')
    expect(summary.exists()).toBe(true)
    expect(summary.find('img').exists()).toBe(false)
    expect(summary.findAll('a').map(a => a.attributes('href')).filter(h => /^javascript:/i.test(h || ''))).toEqual([])
    expect(summary.text()).toContain('<img src=x')
  })

  it('MetadataViewer never turns a javascript: URL into a link and escapes markup', () => {
    const cfg = {
      standard: 't',
      groups: [{ id: 'g', label: { de: 'G' }, fields: ['a:uri', 'a:dist', 'a:text'] }],
      fields: {
        'a:uri': { id: 'a:uri', type: 'uri', label: { de: 'Uri' } },
        'a:dist': { id: 'a:dist', type: 'distribution-editor', label: { de: 'Dist' } },
        'a:text': { id: 'a:text', type: 'text', label: { de: 'Text' } }
      }
    }
    const w = mount(MetadataViewer, {
      props: { config: cfg, lang: 'de', modelValue: { 'a:uri': JS, 'a:text': XSS, 'a:dist': [{ 'dcat:accessURL': JS, 'dcat:downloadURL': 'data:text/html,<script>1</script>' }] } }
    })
    expect(w.findAll('a').map(a => a.attributes('href'))).toEqual([])
    expect(w.find('img').exists()).toBe(false)
  })

  it('OntoViewer never turns javascript:/data: URLs into links (uri, link button, distribution)', async () => {
    const cfg = {
      standard: 't',
      sections: [{ type: 'section', id: 's', label: { de: 'S' }, fields: ['a:uri', 'a:btn', 'a:dist'] }],
      fields: {
        'a:uri': { id: 'a:uri', type: 'uri', label: { de: 'Uri' }, viewType: 'uri' },
        'a:btn': { id: 'a:btn', type: 'uri', label: { de: 'Btn' }, viewType: 'link-button' },
        'a:dist': { id: 'a:dist', type: 'distribution-editor', label: { de: 'Dist' }, viewType: 'distribution' }
      }
    }
    const w = mount(OntoViewer, {
      props: { config: cfg, lang: 'de', data: { 'a:uri': [JS, 'https://ok.example/x'], 'a:btn': JS, 'a:dist': [{ 'dcat:accessURL': JS, 'dcat:downloadURL': 'data:text/html;base64,AAAA' }] } }
    })
    await flushPromises()
    const hrefs = w.findAll('a').map(a => a.attributes('href'))
    expect(hrefs.filter(h => /^(javascript|data):/i.test(h || ''))).toEqual([])
    expect(hrefs).toContain('https://ok.example/x')
  })
})
