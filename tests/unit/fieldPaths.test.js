import { describe, it, expect, beforeAll } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { Parser } from 'n3'
import jsonld from 'jsonld'
import { RDFExporter } from '../../src/services/RDFExporter.js'
import { RDFImporter } from '../../src/services/RDFImporter.js'
import { SHACLValidationService } from '../../src/services/SHACLValidationService.js'
import { FormConfigResolver } from '../../src/services/FormConfigResolver.js'
import MetadataForm from '../../src/components/MetadataForm.vue'
import { valuesForPath, targetFieldId, fieldIdsByPath } from '../../src/config/fieldPaths.js'
import { installDiskFetch } from './helpers/standards.js'

const LEG = 'http://data.europa.eu/r5r/applicableLegislation'
const HVD = 'http://data.europa.eu/eli/reg_impl/2023/138/oj'
const ODD = 'http://data.europa.eu/eli/dir/2019/1024/oj'
const AT = 'https://www.ris.bka.gv.at/eli/bgbl/i/2000/163'
const AT2 = 'https://www.ris.bka.gv.at/eli/bgbl/i/2018/165'

const fields = {
  'dct:title': { id: 'dct:title', type: 'langstring', label: { de: 'Titel', en: 'Title' } },
  'dcatap:applicableLegislation': {
    id: 'dcatap:applicableLegislation', type: 'select', multiple: true, path: LEG,
    label: { de: 'Europäische Rechtsgrundlage', en: 'European Legal Basis' },
    options: [{ value: HVD, label: { de: 'HVD', en: 'HVD' } }, { value: ODD, label: { de: 'ODD', en: 'ODD' } }]
  },
  'dcatap:applicableLegislation#national': {
    id: 'dcatap:applicableLegislation#national', path: 'dcatap:applicableLegislation', type: 'uri', multiple: true,
    label: { de: 'Nationale Rechtsgrundlage', en: 'National Legal Basis' }
  }
}
const config = {
  standard: 'test', rootClass: 'dcat:Dataset', fields,
  groups: [{ id: 'g', label: { de: 'G', en: 'G' }, fields: Object.keys(fields) }]
}
const data = {
  'dct:title': { de: 'Titel', en: '' },
  'dcatap:applicableLegislation': [HVD, ODD],
  'dcatap:applicableLegislation#national': [AT, AT2]
}

const exporter = new RDFExporter()
const importer = new RDFImporter()

function legislationIn(turtle) {
  return new Parser().parse(turtle).filter(q => q.predicate.value === LEG).map(q => q.object.value).sort()
}

describe('one property in several fields ("path")', () => {
  describe('export', () => {
    it('Turtle: all values of both fields under the one property', () => {
      expect(legislationIn(exporter.toTurtle(data, config))).toEqual([AT, AT2, HVD, ODD].sort())
    })

    it('JSON-LD: the second field does not overwrite the first', async () => {
      const [node] = await jsonld.expand(JSON.parse(exporter.toJSONLD(data, config)))
      expect(node[LEG].map(o => o['@id']).sort()).toEqual([AT, AT2, HVD, ODD].sort())
    })

    it('RDF/XML: all values, and no element named after the field id', () => {
      const xml = exporter.toRDFXML(data, config)
      expect(xml).not.toContain('#national')
      const doc = new DOMParser().parseFromString(xml, 'application/xml')
      const values = [...doc.getElementsByTagNameNS('http://data.europa.eu/r5r/', 'applicableLegislation')].map(e => e.getAttribute('rdf:resource'))
      expect(values.sort()).toEqual([AT, AT2, HVD, ODD].sort())
    })

    it('the same value entered in both fields is written once', () => {
      const twice = { 'dcatap:applicableLegislation': [HVD], 'dcatap:applicableLegislation#national': [HVD] }
      expect(legislationIn(exporter.toTurtle(twice, config))).toEqual([HVD])
    })
  })

  describe('import puts every value back into its field', () => {
    it.each(['toTurtle', 'toJSONLD', 'toRDFXML'])('round trip via %s', async (fmt) => {
      const text = exporter[fmt](data, config)
      const from = { toTurtle: 'fromTurtle', toJSONLD: 'fromJSONLD', toRDFXML: 'fromRDFXML' }[fmt]
      const back = await importer[from](text, config)
      expect(back['dcatap:applicableLegislation']).toEqual([HVD, ODD])
      expect(back['dcatap:applicableLegislation#national']).toEqual([AT, AT2])
    })

    it('a field claims values by its options or its valuePattern; the rest goes to the catch-all', () => {
      const f = {
        eu: { path: 'p', options: [{ value: HVD }] },
        euPattern: { path: 'p', valuePattern: '^https?://data\\.europa\\.eu/eli/' },
        rest: { path: 'p' }
      }
      const ids = ['eu', 'euPattern', 'rest']
      expect(targetFieldId(ids, f, HVD)).toBe('eu')
      expect(targetFieldId(ids, f, ODD)).toBe('euPattern')
      expect(targetFieldId(ids, f, AT)).toBe('rest')
    })

    it('without a catch-all field, unclaimed values go to the first field (nothing is lost)', () => {
      const f = { a: { path: 'p', options: [{ value: HVD }] }, b: { path: 'p', valuePattern: '^urn:' } }
      expect(targetFieldId(['a', 'b'], f, AT)).toBe('a')
    })

    it('compares prefixed and full-IRI paths as the same property', () => {
      const byPath = fieldIdsByPath(fields, (p) => p.replace('dcatap:', 'http://data.europa.eu/r5r/'))
      expect(byPath.get(LEG)).toEqual(['dcatap:applicableLegislation', 'dcatap:applicableLegislation#national'])
    })
  })

  describe('SHACL validation counts all fields of a property together', () => {
    const shapes = (constraint) => `
      @prefix sh: <http://www.w3.org/ns/shacl#> .
      @prefix dcat: <http://www.w3.org/ns/dcat#> .
      @prefix dcatap: <http://data.europa.eu/r5r/> .
      @prefix ex: <http://example.org/> .
      ex:S a sh:NodeShape ; sh:targetClass dcat:Dataset ;
        sh:property [ sh:path dcatap:applicableLegislation ; ${constraint} ] .`

    it('sh:minCount is met by a value in the second field', async () => {
      const r = await new SHACLValidationService().validate(shapes('sh:minCount 1'), { 'dcatap:applicableLegislation#national': [AT] }, config)
      expect(r.violations).toEqual([])
    })

    it('sh:maxCount sees the values of both fields, and the message points to a real field', async () => {
      const r = await new SHACLValidationService().validate(shapes('sh:maxCount 2'), data, config)
      expect(r.violations.map(v => v.constraint)).toEqual(['maxCount'])
      expect(r.violations[0].fieldId).toBe('dcatap:applicableLegislation')
      expect(r.violations[0].groupId).toBe('g')
    })

    it('valuesForPath merges both fields into one list', () => {
      const compact = (p) => p.replace('http://data.europa.eu/r5r/', 'dcatap:')
      expect(valuesForPath(data, fields, 'dcatap:applicableLegislation', compact)).toEqual([HVD, ODD, AT, AT2])
      expect(valuesForPath({ 'dct:title': 'x' }, fields, 'dct:title')).toBe('x')
    })
  })

  describe('form', () => {
    it('shows both fields with their own labels and keeps their values apart', async () => {
      const w = mount(MetadataForm, { props: { config, lang: 'de', modelValue: data, wizard: false } })
      await flushPromises()
      expect(w.text()).toContain('Europäische Rechtsgrundlage')
      expect(w.text()).toContain('Nationale Rechtsgrundlage')
      expect(w.find('[id="field-dcatap:applicableLegislation#national"]').exists()).toBe(true)
    })

    it('"go to field" in the validation report finds the field (ids contain ":")', async () => {
      const w = mount(MetadataForm, {
        props: { config, lang: 'de', modelValue: data, wizard: false },
        attachTo: document.body
      })
      await flushPromises()
      const target = document.getElementById('field-dcatap:applicableLegislation#national')
      target.scrollIntoView = () => {}
      // navigateToField is what the report's "go to field" button calls
      await w.vm.$.setupState.navigateToField({ fieldId: 'dcatap:applicableLegislation#national', groupId: 'g' })
      expect(document.activeElement && target.contains(document.activeElement)).toBe(true)
      w.unmount()
    })
  })
})

describe('bundled Austrian profiles: European and national legal basis', () => {
  beforeAll(() => installDiskFetch())

  it.each(['dcat-ap-at', 'dcat-ap-at-easy', 'dzg'])('%s: two fields, one property, values split on import', async (id) => {
    const cfg = await new FormConfigResolver().resolve(id)
    const eu = cfg.fields['dcatap:applicableLegislation']
    const nat = cfg.fields['dcatap:applicableLegislation#national']
    expect(eu.label.de).toBe('Europäische Rechtsgrundlage')
    expect(nat.label.de).toBe('Nationale Rechtsgrundlage')
    expect(cfg.groups.some(g => g.fields.includes('dcatap:applicableLegislation#national'))).toBe(true)
    // inherits the shape's definition of the property, but not "required"
    expect(nat.required).toBe(false)

    const form = {
      'dcatap:applicableLegislation': eu.multiple ? [HVD] : HVD,
      'dcatap:applicableLegislation#national': [AT]
    }
    const ttl = new RDFExporter().toTurtle(form, cfg)
    expect(legislationIn(ttl)).toEqual([AT, HVD].sort())
    const back = await new RDFImporter().fromTurtle(ttl, cfg)
    expect(back['dcatap:applicableLegislation']).toEqual(form['dcatap:applicableLegislation'])
    expect(back['dcatap:applicableLegislation#national']).toEqual([AT])
  })
})

describe('read-only view of the Austrian profile', () => {
  beforeAll(() => installDiskFetch())

  it('lists the national legal basis too, so its values are not hidden', async () => {
    const { ViewConfigResolver } = await import('../../src/services/ViewConfigResolver.js')
    const view = await new ViewConfigResolver().resolve('dcat-ap-at')
    const listed = JSON.stringify(view.sections)
    expect(listed).toContain('"dcatap:applicableLegislation"')
    expect(listed).toContain('"dcatap:applicableLegislation#national"')
    expect(view.fields['dcatap:applicableLegislation#national'].label.de).toBe('Nationale Rechtsgrundlage')
  })
})
