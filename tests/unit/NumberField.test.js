import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import NumberField from '../../src/components/fields/NumberField.vue'

describe('NumberField', () => {
  it('renders a number input', () => {
    const field = { id: 'dcat:byteSize', label: { de: 'Dateigröße' } }
    const w = mount(NumberField, { props: { field, lang: 'de', modelValue: 1024 } })
    expect(w.find('input').attributes('type')).toBe('number')
    expect(w.find('input').element.value).toBe('1024')
  })

  it('sets min="0" for a non-negative datatype', () => {
    const field = { id: 'dcat:byteSize', label: { de: 'Dateigröße' }, datatype: 'xsd:nonNegativeInteger' }
    const w = mount(NumberField, { props: { field, lang: 'de', modelValue: '' } })
    expect(w.find('input').attributes('min')).toBe('0')
  })

  it('does not set min for a plain decimal datatype', () => {
    const field = { id: 'dcat:spatialResolutionInMeters', label: { de: 'Auflösung' }, datatype: 'xsd:decimal' }
    const w = mount(NumberField, { props: { field, lang: 'de', modelValue: '' } })
    expect(w.find('input').attributes('min')).toBeUndefined()
  })

  it('sets step="1" for an integer datatype', () => {
    const field = { id: 'dcat:byteSize', label: { de: 'Dateigröße' }, datatype: 'xsd:nonNegativeInteger' }
    const w = mount(NumberField, { props: { field, lang: 'de', modelValue: '' } })
    expect(w.find('input').attributes('step')).toBe('1')
  })

  it('sets step="any" for a decimal datatype', () => {
    const field = { id: 'dcat:spatialResolutionInMeters', label: { de: 'Auflösung' }, datatype: 'xsd:decimal' }
    const w = mount(NumberField, { props: { field, lang: 'de', modelValue: '' } })
    expect(w.find('input').attributes('step')).toBe('any')
  })

  it('emits a parsed integer for an integer datatype', async () => {
    const field = { id: 'dcat:byteSize', label: { de: 'Dateigröße' }, datatype: 'xsd:nonNegativeInteger' }
    const w = mount(NumberField, { props: { field, lang: 'de', modelValue: '' } })
    await w.find('input').setValue('1024')
    expect(w.emitted('update:modelValue')[0][0]).toBe(1024)
  })

  it('emits a parsed float for a decimal datatype', async () => {
    const field = { id: 'dcat:spatialResolutionInMeters', label: { de: 'Auflösung' }, datatype: 'xsd:decimal' }
    const w = mount(NumberField, { props: { field, lang: 'de', modelValue: '' } })
    await w.find('input').setValue('1.5')
    expect(w.emitted('update:modelValue')[0][0]).toBe(1.5)
  })

  it('emits an empty string when the input is cleared', async () => {
    const field = { id: 'dcat:byteSize', label: { de: 'Dateigröße' } }
    const w = mount(NumberField, { props: { field, lang: 'de', modelValue: 1024 } })
    await w.find('input').setValue('')
    expect(w.emitted('update:modelValue')[0][0]).toBe('')
  })
})
