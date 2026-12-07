import { describe, it, expect } from 'vitest'
import { validateField, validateForm } from '../../src/composables/useValidation.js'

describe('validateField', () => {
  describe('required check', () => {
    it('returns error when required and value is empty string', () => {
      const errors = validateField({ required: true }, '', 'en')
      expect(errors).toEqual(['This field is required.'])
    })

    it('returns German error when lang=de', () => {
      const errors = validateField({ required: true }, '', 'de')
      expect(errors).toEqual(['Dieses Feld ist erforderlich.'])
    })

    it('uses custom errorMessages if provided', () => {
      const field = {
        required: true,
        errorMessages: { required: { en: 'Custom required msg', de: 'Benutzerdefiniert' } }
      }
      expect(validateField(field, '', 'en')).toEqual(['Custom required msg'])
      expect(validateField(field, '', 'de')).toEqual(['Benutzerdefiniert'])
    })

    it('returns no errors for required field with a value', () => {
      expect(validateField({ required: true }, 'some value', 'en')).toEqual([])
    })

    it('returns no errors for required field with non-empty object', () => {
      expect(validateField({ required: true }, { de: 'Titel' }, 'en')).toEqual([])
    })

    it('returns no errors for required field with non-empty array', () => {
      expect(validateField({ required: true }, ['item1'], 'en')).toEqual([])
    })

    it('returns error for required field with empty array', () => {
      const errors = validateField({ required: true }, [], 'en')
      expect(errors).toHaveLength(1)
    })

    it('returns no error for required field with array item that has lang key set', () => {
      // hasValue considers { value: '', lang: 'de' } as having a value because lang is non-empty
      const errors = validateField({ required: true }, [{ value: '', lang: 'de' }], 'en')
      expect(errors).toHaveLength(0)
    })

    it('returns error for required field with array of fully empty objects', () => {
      const errors = validateField({ required: true }, [{}], 'en')
      expect(errors).toHaveLength(1)
    })
  })

  describe('named validator', () => {
    it('runs isURI validator when field.validate = "isURI"', () => {
      const field = { validate: 'isURI' }
      expect(validateField(field, 'not-a-url', 'en')).toEqual(['Invalid URL.'])
      expect(validateField(field, 'https://example.com', 'en')).toEqual([])
    })

    it('does not run validator on empty value', () => {
      const field = { validate: 'isURI' }
      expect(validateField(field, '', 'en')).toEqual([])
    })

    it('warns for unknown validator name', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const field = { validate: 'unknownValidator' }
      validateField(field, 'some value', 'en')
      expect(warn).toHaveBeenCalled()
      warn.mockRestore()
    })
  })

  describe('object subfields', () => {
    it('validates required sub-fields when object has input', () => {
      const field = {
        type: 'object',
        subFields: [
          { id: 'foaf:name', label: { en: 'Name', de: 'Name' }, required: true }
        ]
      }
      const value = { 'foaf:name': '' , 'foaf:mbox': 'test@test.com' }
      const errors = validateField(field, value, 'en')
      expect(errors.length).toBeGreaterThan(0)
      expect(errors[0]).toContain('Name')
    })

    it('does not validate sub-fields when object is empty', () => {
      const field = {
        type: 'object',
        subFields: [
          { id: 'foaf:name', required: true }
        ]
      }
      const errors = validateField(field, {}, 'en')
      expect(errors).toEqual([])
    })
  })

  describe('repeatable sub-object subfields (e.g. distribution-editor)', () => {
    const field = {
      type: 'distribution-editor',
      subFields: [
        { id: 'dcat:accessURL', label: { en: 'Access URL' }, required: true, validate: 'isURI' }
      ]
    }

    it('validates each array item\'s subfields, prefixed with the item index', () => {
      const value = [
        { 'dcat:accessURL': 'https://example.com' },
        { 'dcat:accessURL': '', 'dct:title': 'has some other input' }
      ]
      const errors = validateField(field, value, 'en')
      expect(errors).toHaveLength(1)
      expect(errors[0]).toContain('#2')
      expect(errors[0]).toContain('Access URL')
    })

    it('skips items with no input at all', () => {
      const value = [{ 'dcat:accessURL': '', 'dct:title': '' }]
      expect(validateField(field, value, 'en')).toEqual([])
    })

    it('returns no errors when all items are valid', () => {
      const value = [{ 'dcat:accessURL': 'https://example.com' }]
      expect(validateField(field, value, 'en')).toEqual([])
    })

    it('is a no-op for non-array values', () => {
      expect(validateField(field, undefined, 'en')).toEqual([])
    })
  })
})

describe('validateForm', () => {
  const config = {
    fields: {
      'dct:title': { required: true, type: 'langstring' },
      'dct:description': { type: 'textarea' },
      'dct:identifier': { validate: 'isURI' },
      'dct:hidden': { visible: false, required: true }
    },
    groups: [
      { fields: ['dct:title', 'dct:description', 'dct:identifier', 'dct:hidden'] }
    ]
  }

  it('returns errors for invalid fields', () => {
    const result = validateForm(config, {}, 'en')
    expect(result['dct:title']).toBeDefined()
    expect(result['dct:title']).toHaveLength(1)
  })

  it('does not include hidden fields', () => {
    const result = validateForm(config, {}, 'en')
    expect(result['dct:hidden']).toBeUndefined()
  })

  it('does not include fields not in any group', () => {
    const configWithExtra = {
      fields: {
        'dct:title': { required: true },
        'extra:field': { required: true }
      },
      groups: [{ fields: ['dct:title'] }]
    }
    const result = validateForm(configWithExtra, {}, 'en')
    expect(result['extra:field']).toBeUndefined()
  })

  it('returns empty object when all fields are valid', () => {
    const result = validateForm(config, {
      'dct:title': { de: 'Test Titel', en: '' },
      'dct:identifier': 'https://example.com'
    }, 'en')
    expect(Object.keys(result)).toHaveLength(0)
  })

  it('returns empty object when config has no fields', () => {
    expect(validateForm({}, {}, 'en')).toEqual({})
    expect(validateForm(null, {}, 'en')).toEqual({})
  })
})

describe('requiredIf (conditional required)', () => {
  const hvdConfig = {
    fields: {
      'dcatap:applicableLegislation': { type: 'select' },
      'dcatap:hvdCategory': { type: 'select', visibleIf: 'ifHVDLegislation', requiredIf: 'ifHVDLegislation' }
    },
    groups: [{ fields: ['dcatap:applicableLegislation', 'dcatap:hvdCategory'] }]
  }
  const HVD_URI = 'http://data.europa.eu/eli/reg_impl/2023/138/oj'

  it('does not require hvdCategory when HVD legislation is not selected', () => {
    const errors = validateForm(hvdConfig, { 'dcatap:applicableLegislation': '' }, 'en')
    expect(errors['dcatap:hvdCategory']).toBeUndefined()
  })

  it('requires hvdCategory when HVD legislation is selected and category is empty', () => {
    const errors = validateForm(hvdConfig, { 'dcatap:applicableLegislation': HVD_URI, 'dcatap:hvdCategory': '' }, 'en')
    expect(errors['dcatap:hvdCategory']).toEqual(['This field is required.'])
  })

  it('does not error when HVD legislation is selected and category has a value', () => {
    const errors = validateForm(hvdConfig, {
      'dcatap:applicableLegislation': HVD_URI,
      'dcatap:hvdCategory': 'http://data.europa.eu/bna/c_164e0bf5'
    }, 'en')
    expect(errors['dcatap:hvdCategory']).toBeUndefined()
  })

  it('validateField with requiredIf returns no error when condition not met', () => {
    const field = { requiredIf: 'ifHVDLegislation' }
    const formData = { 'dcatap:applicableLegislation': '' }
    expect(validateField(field, '', 'en', formData)).toEqual([])
  })

  it('validateField with requiredIf returns error when condition is met', () => {
    const field = { requiredIf: 'ifHVDLegislation' }
    const formData = { 'dcatap:applicableLegislation': HVD_URI }
    expect(validateField(field, '', 'en', formData)).toEqual(['This field is required.'])
  })
})

describe('numeric fields (type: "number")', () => {
  it('accepts a plain non-negative integer for an xsd:nonNegativeInteger field', () => {
    const field = { type: 'number', datatype: 'xsd:nonNegativeInteger' }
    expect(validateField(field, 1024, 'en')).toEqual([])
  })

  it('rejects a non-numeric value', () => {
    const field = { type: 'number', datatype: 'xsd:nonNegativeInteger' }
    expect(validateField(field, 'abc', 'en')).toEqual(['Please enter a valid number.'])
  })

  it('rejects a negative value for an xsd:nonNegativeInteger field', () => {
    const field = { type: 'number', datatype: 'xsd:nonNegativeInteger' }
    expect(validateField(field, -5, 'en')).toEqual(['Value must not be negative.'])
  })

  it('rejects a fractional value for an xsd:nonNegativeInteger field', () => {
    const field = { type: 'number', datatype: 'xsd:nonNegativeInteger' }
    expect(validateField(field, 1.5, 'en')).toEqual(['Please enter a whole number.'])
  })

  it('allows a negative value for an xsd:decimal field', () => {
    const field = { type: 'number', datatype: 'xsd:decimal' }
    expect(validateField(field, -1.5, 'en')).toEqual([])
  })

  it('allows a fractional value for an xsd:decimal field', () => {
    const field = { type: 'number', datatype: 'xsd:decimal' }
    expect(validateField(field, 0.5, 'en')).toEqual([])
  })

  it('skips numeric validation when the field is empty and not required', () => {
    const field = { type: 'number', datatype: 'xsd:nonNegativeInteger' }
    expect(validateField(field, '', 'en')).toEqual([])
  })
})

describe('the value 0 counts as an entered value', () => {
  const dist = { type: 'distribution-editor', subFields: [
    { id: 'dcat:byteSize', type: 'number', datatype: 'xsd:nonNegativeInteger', required: true },
    { id: 'dcat:accessURL', type: 'uri', required: true }
  ] }

  it('does not report a required numeric sub-field with value 0 as missing', () => {
    const errors = validateField(dist, [{ 'dcat:byteSize': 0, 'dcat:accessURL': 'https://x.org/a' }], 'en')
    expect(errors).toEqual([])
  })

  it('treats an item whose only entry is 0 as started, so its other required fields are checked', () => {
    const errors = validateField(dist, [{ 'dcat:byteSize': 0 }], 'en')
    expect(errors.join(' ')).toContain('dcat:accessURL')
  })
})
