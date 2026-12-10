import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import ExportPanel from '../../src/components/ExportPanel.vue'

const toJSONLDMock = vi.fn(() => '{}')
const toTurtleMock = vi.fn(() => '')
const toRDFXMLMock = vi.fn(() => '')

vi.mock('../../src/services/RDFExporter.js', () => {
  class RDFExporter {
    toJSONLD(...args) { return toJSONLDMock(...args) }
    toTurtle(...args) { return toTurtleMock(...args) }
    toRDFXML(...args) { return toRDFXMLMock(...args) }
  }
  return { RDFExporter }
})

describe('ExportPanel rootClass', () => {
  it('passes the configured rootClass through to the exporter', () => {
    mount(ExportPanel, {
      props: {
        formData: {},
        standard: 'dcat-ap-at-catalogue',
        rootClass: 'dcat:Catalog',
        lang: 'de'
      }
    })

    expect(toJSONLDMock).toHaveBeenCalledWith({}, 'dcat-ap-at-catalogue', 'dcat:Catalog', {}, {}, null)
    expect(toTurtleMock).toHaveBeenCalledWith({}, 'dcat-ap-at-catalogue', 'dcat:Catalog', {}, {}, null)
    expect(toRDFXMLMock).toHaveBeenCalledWith({}, 'dcat-ap-at-catalogue', 'dcat:Catalog', {}, {}, null)
  })

  it('defaults to dcat:Dataset when no rootClass prop is given', () => {
    mount(ExportPanel, {
      props: {
        formData: {},
        standard: 'dcat-ap-at',
        lang: 'de'
      }
    })

    expect(toJSONLDMock).toHaveBeenCalledWith({}, 'dcat-ap-at', 'dcat:Dataset', {}, {}, null)
  })
})

describe('ExportPanel prefixes', () => {
  it('passes the document prefixes (from the loaded SHACL shape) through to the exporter', () => {
    const prefixes = { dzg: 'https://data.gv.at/shapes/dcat-ap-at-dzg#' }
    mount(ExportPanel, {
      props: {
        formData: {},
        standard: 'dzg',
        rootClass: 'dcat:Dataset',
        prefixes,
        lang: 'de'
      }
    })

    expect(toJSONLDMock).toHaveBeenCalledWith({}, 'dzg', 'dcat:Dataset', prefixes, {}, null)
    expect(toTurtleMock).toHaveBeenCalledWith({}, 'dzg', 'dcat:Dataset', prefixes, {}, null)
    expect(toRDFXMLMock).toHaveBeenCalledWith({}, 'dzg', 'dcat:Dataset', prefixes, {}, null)
  })
})

describe('ExportPanel fields', () => {
  it('passes the resolved field metadata through to the exporter, for numeric datatype tagging', () => {
    const fields = { 'dcat:byteSize': { type: 'number', datatype: 'xsd:nonNegativeInteger' } }
    mount(ExportPanel, {
      props: {
        formData: {},
        standard: 'dzg',
        rootClass: 'dcat:Dataset',
        fields,
        lang: 'de'
      }
    })

    expect(toJSONLDMock).toHaveBeenCalledWith({}, 'dzg', 'dcat:Dataset', {}, fields, null)
    expect(toTurtleMock).toHaveBeenCalledWith({}, 'dzg', 'dcat:Dataset', {}, fields, null)
    expect(toRDFXMLMock).toHaveBeenCalledWith({}, 'dzg', 'dcat:Dataset', {}, fields, null)
  })
})

describe('ExportPanel shapeConstraints', () => {
  it('passes the shapes file\'s constraints through, so values are typed as the shapes require', () => {
    const shapeConstraints = { shapes: { 'urn:KindShape': { targetClasses: ['vcard:Kind'], props: {} } } }
    mount(ExportPanel, {
      props: { formData: {}, standard: 'dzg', rootClass: 'dcat:Dataset', shapeConstraints, lang: 'de' }
    })

    expect(toJSONLDMock).toHaveBeenCalledWith({}, 'dzg', 'dcat:Dataset', {}, {}, shapeConstraints)
    expect(toTurtleMock).toHaveBeenCalledWith({}, 'dzg', 'dcat:Dataset', {}, {}, shapeConstraints)
    expect(toRDFXMLMock).toHaveBeenCalledWith({}, 'dzg', 'dcat:Dataset', {}, {}, shapeConstraints)
  })
})
