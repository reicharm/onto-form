import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import { StandardSelector, ValidationReport, ImportPanel, DistributionModal, ExportPanel } from '../../src/index.js'

// The sub-components the library exports for hosts to place themselves.

afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = '' })

describe('StandardSelector', () => {
  const standards = [{ id: 'dcat-ap-at', label: 'DCAT-AP.at' }, { id: 'dzg', label: 'DZG' }]

  it('lists the standards and marks the current one', () => {
    const w = mount(StandardSelector, { props: { standards, modelValue: 'dzg' } })
    expect(w.findAll('option').map(o => [o.element.value, o.text()])).toEqual([['dcat-ap-at', 'DCAT-AP.at'], ['dzg', 'DZG']])
    expect(w.find('select').element.value).toBe('dzg')
  })

  it('emits the id of the chosen standard', async () => {
    const w = mount(StandardSelector, { props: { standards, modelValue: 'dzg' } })
    await w.find('select').setValue('dcat-ap-at')
    expect(w.emitted('update:modelValue')[0]).toEqual(['dcat-ap-at'])
  })

  it('has a default label and takes a custom one', () => {
    expect(mount(StandardSelector, { props: { standards } }).find('label').text()).toBe('Standard:')
    expect(mount(StandardSelector, { props: { standards, label: 'Profil' } }).find('label').text()).toBe('Profil')
  })

  it('renders without options when no standards are given', () => {
    expect(() => mount(StandardSelector)).not.toThrow()
    expect(mount(StandardSelector, { props: { standards: [] } }).findAll('option')).toHaveLength(0)
  })

  it('shows a label that contains markup as text', () => {
    const w = mount(StandardSelector, { props: { standards: [{ id: 'x', label: '<img src=x onerror=alert(1)>' }] } })
    expect(w.find('img').exists()).toBe(false)
  })
})

describe('ValidationReport', () => {
  const v = (over = {}) => ({ fieldId: 'dct:title', groupId: 'g', constraint: 'MinCount', severity: 'violation', messageDe: 'Titel fehlt', messageEn: 'Title missing', fieldLabel: { de: 'Titel', en: 'Title' }, ...over })

  it('says so when there is nothing to report', () => {
    const w = mount(ValidationReport, { props: { violations: [] } })
    expect(w.find('.report-valid').exists()).toBe(true)
  })

  it('counts and groups by severity and shows the message in the current language', () => {
    const violations = [v(), v({ fieldId: 'dct:issued', severity: 'warning', messageDe: 'Datum', messageEn: 'Date' }), v({ fieldId: 'a', severity: 'info', constraint: 'I' })]
    const de = mount(ValidationReport, { props: { violations, lang: 'de' } })
    expect(de.text()).toContain('Titel fehlt')
    expect(de.findAll('.sev-section')).toHaveLength(3)
    const en = mount(ValidationReport, { props: { violations, lang: 'en' } })
    expect(en.text()).toContain('Title missing')
    expect(en.text()).not.toContain('Titel fehlt')
  })

  it('emits close, and navigate with field and group — only for violations that have a group', async () => {
    const w = mount(ValidationReport, { props: { violations: [v(), v({ fieldId: 'nogroup', groupId: undefined })] } })
    expect(w.findAll('.btn-navigate')).toHaveLength(1)
    await w.find('.btn-navigate').trigger('click')
    expect(w.emitted('navigate')[0][0]).toEqual({ fieldId: 'dct:title', groupId: 'g' })
    await w.find('.btn-close').trigger('click')
    expect(w.emitted('close')).toHaveLength(1)
  })

  it('shows several violations of the same field and constraint (no duplicate-key problems)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const w = mount(ValidationReport, { props: { violations: [v(), v(), v({ messageDe: 'zweiter' })] } })
    await w.setProps({ violations: [v(), v({ messageDe: 'neu' }), v(), v()] })
    expect(w.findAll('.violation-row')).toHaveLength(4)
    expect(warn.mock.calls.filter(c => /Duplicate keys/.test(String(c[0])))).toEqual([])
  })

  it('does not hide a violation whose severity is spelled differently', () => {
    const w = mount(ValidationReport, { props: { violations: [v({ severity: 'Violation' }), v({ fieldId: 'b', severity: 'critical' })] } })
    expect(w.findAll('.violation-row')).toHaveLength(2)
    expect(w.find('.report-valid').exists()).toBe(false)
  })

  it('shows messages as text, not markup', () => {
    const w = mount(ValidationReport, { props: { violations: [v({ messageDe: '<img src=x onerror=alert(1)>' })] } })
    expect(w.find('img').exists()).toBe(false)
  })

  it('tolerates a violation without messages or label', () => {
    expect(() => mount(ValidationReport, { props: { violations: [{ fieldId: 'x', constraint: 'C', severity: 'violation' }] } })).not.toThrow()
  })
})

describe('ImportPanel', () => {
  const config = { fields: { 'dct:title': { id: 'dct:title', type: 'text' } } }
  const mountPanel = (props = {}) => mount(ImportPanel, { props: { config, lang: 'de', ...props } })
  const importBtn = (w) => w.find('.btn-import')

  it('cannot import while the text is empty', async () => {
    const w = mountPanel()
    expect(importBtn(w).attributes('disabled')).toBeDefined()
    await w.find('textarea').setValue('   ')
    expect(importBtn(w).attributes('disabled')).toBeDefined()
  })

  it.each([
    ['jsonld', '{"dct:title": "Hallo"}', 0],
    ['turtle', '@prefix dct: <http://purl.org/dc/terms/> . <https://e.org/1> dct:title "Hallo" .', 1],
    ['rdfxml', '<?xml version="1.0"?><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:dcat="http://www.w3.org/ns/dcat#" xmlns:dct="http://purl.org/dc/terms/"><dcat:Dataset><dct:title>Hallo</dct:title></dcat:Dataset></rdf:RDF>', 2]
  ])('imports %s from the text area and emits the form data', async (_format, text, tabIndex) => {
    const w = mountPanel()
    await w.findAll('[role="tab"]')[tabIndex].trigger('click')
    await w.find('textarea').setValue(text)
    await importBtn(w).trigger('click')
    await flushPromises()
    expect(w.emitted('import')[0][0]).toEqual({ 'dct:title': 'Hallo' })
    expect(w.find('.import-error').exists()).toBe(false)
  })

  it('shows the parser message instead of emitting when the text is not valid, and clears it on the next try', async () => {
    const w = mountPanel()
    await w.find('textarea').setValue('{ not json')
    await importBtn(w).trigger('click')
    await flushPromises()
    expect(w.emitted('import')).toBeUndefined()
    expect(w.find('.import-error').attributes('role')).toBe('alert')
    expect(w.find('.import-error').text().length).toBeGreaterThan(3)
    await w.find('textarea').setValue('{"dct:title": "ok"}')
    await importBtn(w).trigger('click')
    await flushPromises()
    expect(w.find('.import-error').exists()).toBe(false)
    expect(w.emitted('import')).toHaveLength(1)
  })

  it('reports a JSON-LD text that is valid JSON but not a document, instead of crashing', async () => {
    const w = mountPanel()
    await w.find('textarea').setValue('null')
    await importBtn(w).trigger('click')
    await flushPromises()
    expect(w.find('.import-error').exists()).toBe(true)
    expect(w.find('.import-error').text()).not.toMatch(/Cannot read properties/)
  })

  it('works without a config (imports nothing, but does not fail)', async () => {
    const w = mountPanel({ config: undefined })
    await w.find('textarea').setValue('{"dct:title": "x"}')
    await importBtn(w).trigger('click')
    await flushPromises()
    expect(w.emitted('import')[0][0]).toEqual({})
  })

  it('loads a chosen file into the text area and shows its name', async () => {
    const w = mountPanel()
    const file = new File(['{"dct:title": "aus Datei"}'], 'meta.jsonld', { type: 'application/ld+json' })
    const input = w.find('input[type="file"]')
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
    await input.trigger('change')
    await vi.waitFor(() => expect(w.find('textarea').element.value).toContain('aus Datei'))
    expect(w.find('.filename').text()).toBe('meta.jsonld')
  })

  it('tells the user when a file cannot be read', async () => {
    const w = mountPanel()
    vi.spyOn(FileReader.prototype, 'readAsText').mockImplementation(function () { this.onerror?.(new Error('read failed')) })
    const input = w.find('input[type="file"]')
    Object.defineProperty(input.element, 'files', { value: [new File(['x'], 'broken.json')], configurable: true })
    await input.trigger('change')
    await nextTick()
    expect(w.find('.import-error').exists()).toBe(true)
  })

  it('offers the file types that belong to the selected format', async () => {
    const w = mountPanel()
    const accept = () => w.find('input[type="file"]').attributes('accept')
    expect(accept()).toContain('.jsonld')
    await w.findAll('[role="tab"]')[1].trigger('click')
    expect(accept()).toContain('.ttl')
    await w.findAll('[role="tab"]')[2].trigger('click')
    expect(accept()).toContain('.rdf')
  })

  it('emits close from the cancel and the close button', async () => {
    const w = mountPanel()
    await w.find('.btn-cancel').trigger('click')
    await w.find('.close-btn').trigger('click')
    expect(w.emitted('close')).toHaveLength(2)
  })
})

describe('DistributionModal', () => {
  const field = {
    id: 'dcat:distribution',
    type: 'distribution-editor',
    subFields: [
      { id: 'dcat:accessURL', type: 'uri', required: true, label: { de: 'Zugangs-URL', en: 'Access URL' } },
      { id: 'dct:title', type: 'text', label: { de: 'Titel', en: 'Title' } }
    ]
  }
  const mountModal = (props = {}) => mount(DistributionModal, { props: { field, lang: 'de', show: true, modelValue: {}, ...props }, attachTo: document.body })
  const body = () => document.body
  const save = () => body().querySelector('.btn-save')

  it('renders nothing while it is not shown, and the form from the field config once it is', async () => {
    const w = mountModal({ show: false })
    expect(body().querySelector('.modal-panel')).toBeNull()
    await w.setProps({ show: true })
    expect(body().querySelector('input[id="dcat:accessURL-body"]')).not.toBeNull()
    expect(body().querySelector('input[id="dct:title"]')).not.toBeNull()
  })

  it('only allows saving once every required sub-field has a value', async () => {
    const w = mountModal()
    expect(save().disabled).toBe(true)
    const input = body().querySelector('input[id="dcat:accessURL-body"]')
    input.value = 'example.org/data.csv'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    expect(save().disabled).toBe(false)
    w.unmount()
  })

  it('emits a copy of the edited distribution on save', async () => {
    const original = { 'dcat:accessURL': 'https://example.org/a' }
    const w = mountModal({ modelValue: original })
    const title = body().querySelector('input[id="dct:title"]')
    title.value = 'Neu'
    title.dispatchEvent(new Event('input'))
    await nextTick()
    save().click()
    const saved = w.emitted('save')[0][0]
    expect(saved).toEqual({ 'dcat:accessURL': 'https://example.org/a', 'dct:title': 'Neu' })
    expect(saved).not.toBe(original)
    expect(original).toEqual({ 'dcat:accessURL': 'https://example.org/a' })
    w.unmount()
  })

  it('emits cancel from the cancel button, the close button and the overlay', async () => {
    const w = mountModal()
    body().querySelector('.btn-cancel').click()
    body().querySelector('.close-btn').click()
    body().querySelector('.modal-overlay').click()
    await nextTick()
    expect(w.emitted('cancel')).toHaveLength(3)
    w.unmount()
  })

  it('starts from the saved distribution again when it is reopened after a cancel (no stale edits)', async () => {
    const w = mountModal({ modelValue: { 'dct:title': 'gespeichert' } })
    const title = () => body().querySelector('input[id="dct:title"]')
    title().value = 'getippt und abgebrochen'
    title().dispatchEvent(new Event('input'))
    await nextTick()
    await w.setProps({ show: false })
    await w.setProps({ show: true })
    expect(title().value).toBe('gespeichert')
    w.unmount()
  })

  it('shows the data of another distribution when the host swaps modelValue', async () => {
    const w = mountModal({ modelValue: { 'dct:title': 'eins' } })
    await w.setProps({ modelValue: { 'dct:title': 'zwei' } })
    expect(body().querySelector('input[id="dct:title"]').value).toBe('zwei')
    w.unmount()
  })

  it('works for a field without sub-fields (nothing required, empty form)', () => {
    expect(() => mountModal({ field: { id: 'dcat:distribution', type: 'distribution-editor' } }).unmount()).not.toThrow()
  })
})

describe('ExportPanel actions', () => {
  const mountPanel = (props = {}) => mount(ExportPanel, { props: { formData: { 'dct:title': 'T' }, standard: 'x', lang: 'de', fields: {}, ...props } })

  it('copies the text of the visible tab', async () => {
    const writeText = vi.fn().mockResolvedValue()
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const w = mountPanel()
    await w.findAll('[role="tab"]')[1].trigger('click')
    await w.find('.btn-copy').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('@prefix'))
    expect(w.find('.copy-status').text()).not.toBe('')
  })

  it('does not fail with an unhandled error when the clipboard is unavailable (e.g. an http page)', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    const w = mountPanel()
    await w.find('.btn-copy').trigger('click')
    await flushPromises()
    process.off('unhandledRejection', unhandled)
    expect(unhandled).not.toHaveBeenCalled()
    expect(w.find('.copy-status').text()).toBe('')
  })

  it.each([[0, 'metadata.jsonld', 'application/ld+json'], [1, 'metadata.ttl', 'text/turtle'], [2, 'metadata.rdf', 'application/rdf+xml']])(
    'downloads tab %i as %s', async (tab, name, mime) => {
      const blobs = []
      URL.createObjectURL = vi.fn(b => { blobs.push(b); return 'blob:x' })
      URL.revokeObjectURL = vi.fn()
      const clicked = []
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { clicked.push(this.download) })
      const w = mountPanel()
      await w.findAll('[role="tab"]')[tab].trigger('click')
      await w.find('.btn-download').trigger('click')
      expect(clicked).toEqual([name])
      expect(blobs[0].type).toBe(mime)
    })

  it('marks a preview as possibly incomplete', () => {
    expect(mountPanel({ preview: true }).find('.preview-notice').exists()).toBe(true)
    expect(mountPanel().find('.preview-notice').exists()).toBe(false)
  })
})
