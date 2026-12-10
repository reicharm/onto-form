import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import ExportPanel from '../../src/components/ExportPanel.vue'

// Unlike ExportPanel.test.js (which mocks the exporter and only checks the
// arguments), this runs the REAL RDFExporter: it proves that what the panel
// receives actually ends up as correctly typed output.

const fields = {
  'dcat:byteSize': { type: 'number', datatype: 'xsd:nonNegativeInteger' },
  'dcat:distribution': {
    type: 'distribution-editor',
    subFields: [{ id: 'dcat:byteSize', type: 'number', datatype: 'xsd:nonNegativeInteger' }]
  }
}
const prefixes = { dzg: 'https://data.gv.at/shapes/dcat-ap-at-dzg#' }
const formData = {
  'dcat:byteSize': 1,
  'dzg:working_state': 'in Bearbeitung',
  'dcat:distribution': [{ 'dcat:accessURL': 'https://x.org/a', 'dcat:byteSize': 0 }]
}

function panelText(props, pane) {
  const w = mount(ExportPanel, { props: { formData, standard: 'dzg', lang: 'de', ...props } })
  return w.find(`#export-panel-${pane}`).text()
}

describe('ExportPanel with the real exporter', () => {
  it('Turtle: numbers are typed (also the value 0 in a distribution) and custom prefixes declared', () => {
    const ttl = panelText({ fields, prefixes }, 'turtle')
    expect(ttl.match(/dcat:byteSize "[01]"\^\^xsd:nonNegativeInteger/g)).toHaveLength(2)
    expect(ttl).toContain('@prefix dzg: <https://data.gv.at/shapes/dcat-ap-at-dzg#> .')
  })

  it('RDF/XML: numbers are typed and custom prefixes declared', () => {
    const xml = panelText({ fields, prefixes }, 'rdfxml')
    expect(xml.match(/XMLSchema#nonNegativeInteger">[01]<\/dcat:byteSize>/g)).toHaveLength(2)
    expect(xml).toContain('xmlns:dzg="https://data.gv.at/shapes/dcat-ap-at-dzg#"')
  })

  it('JSON-LD: numbers are typed', () => {
    const doc = JSON.parse(panelText({ fields, prefixes }, 'jsonld'))
    expect(doc['dcat:byteSize']).toEqual({ '@value': '1', '@type': 'xsd:nonNegativeInteger' })
    expect(doc['dcat:distribution']['dcat:byteSize']).toEqual({ '@value': '0', '@type': 'xsd:nonNegativeInteger' })
  })
})
