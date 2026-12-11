import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, ref, h } from 'vue'
import MetadataForm from '../../src/components/MetadataForm.vue'
import { applyAutoValues, withGeneratedValue } from '../../src/config/fieldAutoFill.js'
import { applyComputes, fieldComputeFns } from '../../src/config/fieldComputes.js'
import { idGenerators } from '../../src/config/idGenerators.js'

const flush = () => new Promise(r => setTimeout(r, 0))

function makeConfig(fields, groupFields = Object.keys(fields)) {
  const withIds = Object.fromEntries(Object.entries(fields).map(([id, f]) => [id, { id, label: { de: id, en: id }, ...f }]))
  return {
    standard: 'test',
    groups: [{ id: 'g', label: { de: 'G', en: 'G' }, fields: groupFields.filter(id => withIds[id].visible !== false) }],
    fields: withIds
  }
}

// Mounts MetadataForm with a real v-model, the way a host app uses it.
function mountWithModel(config, initial = {}, lang = 'de') {
  const model = ref(initial)
  const wrapper = mount({
    render: () => h(MetadataForm, {
      config,
      lang,
      modelValue: model.value,
      'onUpdate:modelValue': v => { model.value = v }
    })
  })
  return { wrapper, model }
}

afterEach(() => {
  delete fieldComputeFns.testUpper
  delete fieldComputeFns.testThrows
  delete idGenerators.testAsync
  vi.restoreAllMocks()
})

describe('hidden fields are still filled automatically', () => {
  it('compute runs for a field with "visible": false', async () => {
    const config = makeConfig({
      'dct:title': { type: 'langstring' },
      'dct:modified': { type: 'date', visible: false, compute: 'setTodayIfTitleAndEmpty' }
    })
    const { wrapper, model } = mountWithModel(config, { 'dct:title': { de: 'Titel', en: '' } })
    await flush()
    expect(wrapper.find('[id="field-dct:modified"]').exists()).toBe(false)
    expect(model.value['dct:modified']).toBe(new Date().toISOString().slice(0, 10))
  })

  it('compute runs for a field whose visibleIf is false', async () => {
    fieldComputeFns.testUpper = (data) => (data['a:src'] || '').toUpperCase() || undefined
    const config = makeConfig({
      'a:src': { type: 'text' },
      'a:derived': { type: 'text', visibleIf: 'ifHVDLegislation', compute: 'testUpper' }
    })
    const { wrapper, model } = mountWithModel(config, { 'a:src': 'abc' })
    await flush()
    expect(wrapper.find('[id="field-a:derived"]').exists()).toBe(false)
    expect(model.value['a:derived']).toBe('ABC')

    model.value = { ...model.value, 'a:src': 'xyz' }
    await flush()
    expect(model.value['a:derived']).toBe('XYZ')
  })

  it('generate runs for hidden fields (visible: false and visibleIf false)', async () => {
    const config = makeConfig({
      'dct:identifier': { type: 'text', visible: false, generate: 'uuid', generateOptions: { prefix: 'https://ex.at/ds/' } },
      'adms:identifier': { type: 'text', visibleIf: 'ifHVDLegislation', generate: 'nanoid' }
    })
    const { model } = mountWithModel(config, {})
    await flush()
    expect(model.value['dct:identifier']).toMatch(/^https:\/\/ex\.at\/ds\/[0-9a-f-]{36}$/)
    expect(model.value['adms:identifier']).toMatch(/^[\w-]{21}$/)
  })

  it('a hidden generated field is refilled when the host clears it (e.g. new record)', async () => {
    const config = makeConfig({ 'dct:identifier': { type: 'text', visible: false, generate: 'uuid' } })
    const { model } = mountWithModel(config, {})
    await flush()
    const first = model.value['dct:identifier']
    model.value = {}
    await flush()
    expect(model.value['dct:identifier']).toBeTruthy()
    expect(model.value['dct:identifier']).not.toBe(first)
  })

  it('an existing (imported) ID is never replaced', async () => {
    const config = makeConfig({ 'dct:identifier': { type: 'text', visible: false, generate: 'uuid' } })
    const { model } = mountWithModel(config, { 'dct:identifier': 'https://ex.at/keep' })
    await flush()
    expect(model.value['dct:identifier']).toBe('https://ex.at/keep')
  })

  it('defaultValue is set for hidden fields that have no value yet, but not over an existing one', async () => {
    const config = makeConfig({
      'dct:accessRights': { type: 'select', visible: false, defaultValue: 'http://publications.europa.eu/resource/authority/access-right/PUBLIC' },
      'dct:license': { type: 'select', visible: false, defaultValue: 'http://default' }
    })
    const { model } = mountWithModel(config, { 'dct:license': 'http://chosen' })
    await flush()
    expect(model.value['dct:accessRights']).toBe('http://publications.europa.eu/resource/authority/access-right/PUBLIC')
    expect(model.value['dct:license']).toBe('http://chosen')
  })

  it('async generators are awaited and written once', async () => {
    let calls = 0
    idGenerators.testAsync = async () => { calls++; return 'async-id' }
    const config = makeConfig({ 'a:id': { type: 'text', visible: false, generate: 'testAsync' } })
    const { model } = mountWithModel(config, {})
    await flush(); await flush()
    expect(model.value['a:id']).toBe('async-id')
    expect(calls).toBe(1)
  })

  it('a multiple field gets the generated ID as array item', () => {
    expect(withGeneratedValue({ multiple: true }, [''], 'x')).toEqual(['x'])
    expect(withGeneratedValue({ multiple: true }, undefined, 'x')).toEqual(['x'])
    expect(withGeneratedValue({ multiple: false }, '', 'x')).toBe('x')
  })

  it('a throwing compute function does not break the form', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    fieldComputeFns.testThrows = () => { throw new Error('boom') }
    const config = makeConfig({
      'a:broken': { type: 'text', visible: false, compute: 'testThrows' },
      'dct:modified': { type: 'date', visible: false, compute: 'setToday' }
    })
    const { model } = mountWithModel(config, {})
    await flush()
    expect(model.value['dct:modified']).toBe(new Date().toISOString().slice(0, 10))
    expect(console.warn).toHaveBeenCalled()
  })

  it('applyAutoValues returns the same object when nothing changes (no watcher loop)', () => {
    const config = makeConfig({ 'a:x': { type: 'text', defaultValue: 'd' } })
    const data = { 'a:x': 'set' }
    expect(applyAutoValues(config, data, 'de')).toBe(data)
    expect(applyComputes(config, data, 'de')).toBe(data)
  })
})

describe('visible editable fields with a generator', () => {
  it('get an ID on load, and the user may clear it without it coming back', async () => {
    const config = makeConfig({ 'dct:identifier': { type: 'text', generate: 'uuid' } })
    const { wrapper, model } = mountWithModel(config, {})
    await flush()
    expect(model.value['dct:identifier']).toMatch(/[0-9a-f-]{36}/)

    const input = wrapper.find('input[id="dct:identifier"]')
    await input.setValue('')
    await flush()
    expect(model.value['dct:identifier']).toBe('')

    await wrapper.find('.btn-generate').trigger('click')
    await flush()
    expect(model.value['dct:identifier']).toMatch(/[0-9a-f-]{36}/)
  })

  it('generates exactly one ID on load (no second one from the field component)', async () => {
    const spy = vi.spyOn(idGenerators, 'uuid')
    const config = makeConfig({ 'dct:identifier': { type: 'text', generate: 'uuid' } })
    mountWithModel(config, {})
    await flush(); await flush()
    expect(spy).toHaveBeenCalledTimes(1)
  })
})

describe('"readonly": true', () => {
  it('is shown with its value but cannot be edited', async () => {
    const config = makeConfig({
      'dct:identifier': { type: 'text', readonly: true, generate: 'uuid' },
      'dct:title': { type: 'text' }
    })
    const { wrapper, model } = mountWithModel(config, {})
    await flush()
    const input = wrapper.find('input[id="dct:identifier"]')
    expect(input.exists()).toBe(true)
    expect(input.element.value).toBe(model.value['dct:identifier'])
    expect(input.element.matches(':disabled')).toBe(true)
    expect(wrapper.find('[id="field-dct:identifier"]').classes()).toContain('field-readonly')
    // no regenerate button, and the editable field next to it is unaffected
    expect(wrapper.find('[id="field-dct:identifier"] .btn-generate').exists()).toBe(false)
    expect(wrapper.find('input[id="dct:title"]').element.matches(':disabled')).toBe(false)
  })

  it('ignores input events even if a control is not disabled (e.g. custom widgets)', async () => {
    const config = makeConfig({ 'a:fixed': { type: 'text', readonly: true } })
    const { wrapper, model } = mountWithModel(config, { 'a:fixed': 'orig' })
    const input = wrapper.find('input[id="a:fixed"]')
    input.element.value = 'changed'
    await input.trigger('input')
    await flush()
    expect(model.value['a:fixed']).toBe('orig')
  })

  it('is filled by compute and keeps following it', async () => {
    fieldComputeFns.testUpper = (data) => (data['a:src'] || '').toUpperCase() || undefined
    const config = makeConfig({
      'a:src': { type: 'text' },
      'a:derived': { type: 'text', readonly: true, compute: 'testUpper' }
    })
    const { wrapper, model } = mountWithModel(config, {})
    await wrapper.find('input[id="a:src"]').setValue('abc')
    await flush()
    expect(model.value['a:derived']).toBe('ABC')
    expect(wrapper.find('input[id="a:derived"]').element.value).toBe('ABC')
  })

  it('disables nested controls too (select, repeatable and object fields)', async () => {
    const config = makeConfig({
      'a:sel': { type: 'select', readonly: true, options: [{ value: 'http://x', label: { de: 'X', en: 'X' } }] },
      'a:many': { type: 'text', multiple: true, readonly: true },
      'a:obj': { type: 'object', readonly: true, subFields: [{ id: 'foaf:name', type: 'text', label: { de: 'Name', en: 'Name' } }] }
    })
    const { wrapper } = mountWithModel(config, { 'a:sel': 'http://x', 'a:many': ['one', 'two'], 'a:obj': { 'foaf:name': 'N' } })
    await flush()
    const controls = wrapper.findAll('.field-readonly input, .field-readonly select, .field-readonly textarea, .field-readonly button')
    expect(controls.length).toBeGreaterThan(3)
    for (const c of controls) expect(c.element.matches(':disabled')).toBe(true)
  })

  it('works for a single sub-field of an object field', async () => {
    const config = makeConfig({
      'a:obj': { type: 'object', subFields: [
        { id: 'foaf:name', type: 'text', label: { de: 'Name', en: 'Name' } },
        { id: 'foaf:mbox', type: 'text', readonly: true, label: { de: 'Mail', en: 'Mail' } }
      ] }
    })
    const { wrapper } = mountWithModel(config, { 'a:obj': { 'foaf:name': 'N', 'foaf:mbox': 'm@x.at' } })
    await flush()
    expect(wrapper.find('input[id="foaf:mbox"]').element.matches(':disabled')).toBe(true)
    expect(wrapper.find('input[id="foaf:name"]').element.matches(':disabled')).toBe(false)
  })

  it('is still exported and validated (a required read-only field must be filled automatically)', async () => {
    const config = makeConfig({ 'a:auto': { type: 'text', readonly: true, required: true } })
    const { wrapper } = mountWithModel(config, {})
    await flush()
    const { validateForm } = await import('../../src/composables/useValidation.js')
    expect(validateForm(config, {}, 'de')['a:auto']).toBeTruthy()
    expect(wrapper.find('input[id="a:auto"]').exists()).toBe(true)
  })
})
