import { describe, it, expect, beforeAll } from 'vitest'
import fs from 'node:fs'
import { FormConfigResolver } from '../../src/services/FormConfigResolver.js'
import { RDFExporter } from '../../src/services/RDFExporter.js'
import { RDFImporter } from '../../src/services/RDFImporter.js'

// Export → import round trip against the REAL dzg profile (real SHACL + UI
// config through the real resolver): nested objects, multiple values, language
// strings, custom namespaces and numeric datatypes must all survive.

let config
let formData

beforeAll(async () => {
  global.fetch = async (url) => {
    const m = String(url).match(/\/(shacl|config|vocabularies)\/(.+)$/)
    const file = m && `public/${m[1]}/${m[2]}`
    if (file && fs.existsSync(file)) {
      const text = fs.readFileSync(file, 'utf8')
      return { ok: true, text: async () => text, json: async () => JSON.parse(text) }
    }
    return { ok: false, status: 404, text: async () => '', json: async () => ({}) }
  }
  config = await new FormConfigResolver().resolve('dzg')

  formData = {
    'dct:identifier': ['https://data.gv.at/dataset/abc-123'],
    'dct:title': [{ value: 'Titel', lang: 'de' }, { value: 'Title', lang: 'en' }],
    'dcat:keyword': [{ value: 'a', lang: 'de' }, { value: 'b', lang: 'de' }],
    'dct:type': ['http://dcat-ap.at/concept/resourcetype/Dataproduct'],
    'dzg:working_state': config.fields['dzg:working_state'].options[0].value,
    'dcat:spatialResolutionInMeters': [10, 0.5],
    'dct:temporal': { 'rdf:type': 'dct:PeriodOfTime', 'dcat:startDate': '2020-01-01', 'dcat:endDate': '2021-01-01' },
    'dct:publisher': {
      'rdf:type': 'foaf:Agent',
      'foaf:name': 'Organisation',
      'vcard:hasAddress': { 'vcard:locality': 'Wien', 'vcard:postal-code': '1010' }
    },
    'dcat:contactPoint': { 'rdf:type': 'vcard:Organization', 'vcard:fn': 'Kontakt', 'vcard:hasEmail': 'kontakt@example.org' },
    'dcat:distribution': [{
      'rdf:type': 'dcat:Distribution',
      'dcat:accessURL': 'https://example.org/data.csv',
      'dcat:byteSize': 0,
      'dct:title': 'Datei',
      'dct:description': { de: 'Beschreibung', en: 'Description' },
      'dcat:spatialResolutionInMeters': 2.5,
      'dcatap:applicableLegislation': ['http://data.europa.eu/eli/reg_impl/2023/138/oj'],
      'spdx:checksum': { 'rdf:type': 'spdx:Checksum', 'spdx:checksumValue': 'abc123' },
      'dcat:accessService': {
        'rdf:type': 'dcat:DataService',
        'dcat:endpointURL': 'https://svc.example.org/e',
        'dct:title': 'Dienst',
        'dcatap:hvdCategory': ['http://data.europa.eu/bna/c_164e0bf5', 'http://data.europa.eu/bna/c_2ca3a2bc']
      }
    }]
  }
})

const exporter = new RDFExporter()
const importer = new RDFImporter()

const exportAs = {
  jsonld: () => exporter.toJSONLD(formData, 'dzg', config.rootClass, config.prefixes, config.fields),
  turtle: () => exporter.toTurtle(formData, 'dzg', config.rootClass, config.prefixes, config.fields),
  rdfxml: () => exporter.toRDFXML(formData, 'dzg', config.rootClass, config.prefixes, config.fields)
}
const importAs = {
  jsonld: (t) => importer.fromJSONLD(t, config),
  turtle: (t) => importer.fromTurtle(t, config),
  rdfxml: (t) => importer.fromRDFXML(t, config)
}

describe('export → import round trip with the real dzg profile', () => {
  for (const format of ['jsonld', 'turtle', 'rdfxml']) {
    it(`${format}: every field survives unchanged`, async () => {
      const imported = await importAs[format](exportAs[format]())
      for (const [key, value] of Object.entries(formData)) {
        expect(imported[key], key).toEqual(value)
      }
    })
  }

  it('uses the (array-valued) dct:identifier as the dataset subject / @id / rdf:about', () => {
    expect(exportAs.turtle()).toContain('<https://data.gv.at/dataset/abc-123> a dcat:Dataset')
    expect(JSON.parse(exportAs.jsonld())['@id']).toBe('https://data.gv.at/dataset/abc-123')
    expect(exportAs.rdfxml()).toContain('rdf:about="https://data.gv.at/dataset/abc-123"')
  })
})
