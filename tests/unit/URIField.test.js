import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import URIField from '../../src/components/fields/URIField.vue'

describe('URIField', () => {
  const emailField = { id: 'vcard:hasEmail', type: 'email', label: { de: 'E-Mail', en: 'Email' } }
  const uriField = { id: 'dct:identifier', type: 'uri', label: { de: 'Identifikator', en: 'Identifier' } }

  it('renders a protocol select for plain uri fields', () => {
    const w = mount(URIField, { props: { field: uriField, lang: 'de', modelValue: 'https://example.com' } })
    expect(w.find('select').exists()).toBe(true)
    expect(w.find('.protocol-sep').exists()).toBe(true)
    expect(w.find('input').attributes('type')).toBe('text')
  })

  it('renders no protocol select or separator in email mode', () => {
    const w = mount(URIField, { props: { field: emailField, lang: 'de', modelValue: '' } })
    expect(w.find('select').exists()).toBe(false)
    expect(w.find('.protocol-sep').exists()).toBe(false)
  })

  it('renders an email input with email inputmode in email mode', () => {
    const w = mount(URIField, { props: { field: emailField, lang: 'de', modelValue: 'kontakt@example.org' } })
    const input = w.find('input')
    expect(input.attributes('type')).toBe('email')
    expect(input.attributes('inputmode')).toBe('email')
    expect(input.element.value).toBe('kontakt@example.org')
  })

  it('uses name@example.com as placeholder fallback in email mode', () => {
    const w = mount(URIField, { props: { field: emailField, lang: 'de', modelValue: '' } })
    expect(w.find('input').attributes('placeholder')).toBe('name@example.com')
  })

  it('emits the bare email without a protocol prefix', async () => {
    const w = mount(URIField, { props: { field: emailField, lang: 'de', modelValue: '' } })
    await w.find('input').setValue('kontakt@example.org')
    expect(w.emitted('update:modelValue')[0][0]).toBe('kontakt@example.org')
  })

  it('strips a pasted mailto: prefix on input', async () => {
    const w = mount(URIField, { props: { field: emailField, lang: 'de', modelValue: '' } })
    await w.find('input').setValue('mailto:kontakt@example.org')
    expect(w.emitted('update:modelValue')[0][0]).toBe('kontakt@example.org')
    expect(w.find('input').element.value).toBe('kontakt@example.org')
  })

  it('shortens an incoming modelValue that already contains a mailto: prefix', async () => {
    const w = mount(URIField, { props: { field: emailField, lang: 'de', modelValue: '' } })
    await w.setProps({ modelValue: 'mailto:kontakt@example.org' })
    expect(w.find('input').element.value).toBe('kontakt@example.org')
  })
})
