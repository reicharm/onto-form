import { describe, it, expect, vi } from 'vitest'
import { RDFExporter } from '../../src/services/RDFExporter.js'
import { extractShapeConstraints } from '../../src/services/ShapeConstraints.js'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const exporter = new RDFExporter()

describe('RDFExporter', () => {
  describe('toJSONLD', () => {
    it('produces valid JSON', () => {
      const result = exporter.toJSONLD({})
      expect(() => JSON.parse(result)).not.toThrow()
    })

    it('includes @type dcat:Dataset', () => {
      const doc = JSON.parse(exporter.toJSONLD({}))
      expect(doc['@type']).toBe('dcat:Dataset')
    })

    it('uses dct:identifier as @id', () => {
      const doc = JSON.parse(exporter.toJSONLD({ 'dct:identifier': 'https://example.com/ds/1' }))
      expect(doc['@id']).toBe('https://example.com/ds/1')
    })

    it('uses blank node @id when no identifier', () => {
      const doc = JSON.parse(exporter.toJSONLD({}))
      expect(doc['@id']).toMatch(/^_:dataset_/)
    })

    it('serializes language map fields', () => {
      const fd = { 'dct:title': { de: 'Titel', en: 'Title' } }
      const doc = JSON.parse(exporter.toJSONLD(fd))
      expect(doc['dct:title']).toEqual({ de: 'Titel', en: 'Title' })
    })

    it('omits empty language map entries', () => {
      const fd = { 'dct:title': { de: 'Titel', en: '' } }
      const doc = JSON.parse(exporter.toJSONLD(fd))
      expect(doc['dct:title']).toEqual({ de: 'Titel' })
    })

    it('serializes repeatable fields as array items', () => {
      const fd = { 'dcat:keyword': [
        { value: 'tag1', lang: 'de' },
        { value: 'tag2', lang: 'en' }
      ]}
      const doc = JSON.parse(exporter.toJSONLD(fd))
      expect(Array.isArray(doc['dcat:keyword'])).toBe(true)
      expect(doc['dcat:keyword']).toHaveLength(2)
    })

    it('serializes single-item repeatable field without array wrapper', () => {
      const fd = { 'dcat:keyword': [{ value: 'only', lang: 'de' }] }
      const doc = JSON.parse(exporter.toJSONLD(fd))
      expect(Array.isArray(doc['dcat:keyword'])).toBe(false)
      expect(doc['dcat:keyword']['@value']).toBe('only')
    })

    it('serializes sub-object as blank node omitting rdf:type', () => {
      const fd = { 'dcat:contactPoint': { 'vcard:fn': 'John', 'rdf:type': 'vcard:Kind' } }
      const doc = JSON.parse(exporter.toJSONLD(fd))
      expect(doc['dcat:contactPoint']['vcard:fn']).toBe('John')
      expect(doc['dcat:contactPoint']['rdf:type']).toBeUndefined()
    })

    it('includes @type in sub-object when rdf:type is set', () => {
      const fd = { 'dct:temporal': { 'rdf:type': 'dct:PeriodOfTime', 'dcat:startDate': '2020-01-01' } }
      const doc = JSON.parse(exporter.toJSONLD(fd))
      expect(doc['dct:temporal']['@type']).toBe('dct:PeriodOfTime')
    })

    it('omits null and empty string values', () => {
      const fd = { 'dct:title': null, 'dct:description': '', 'dct:identifier': 'https://x.com' }
      const doc = JSON.parse(exporter.toJSONLD(fd))
      expect(doc['dct:title']).toBeUndefined()
      expect(doc['dct:description']).toBeUndefined()
    })

    it('includes @context', () => {
      const doc = JSON.parse(exporter.toJSONLD({}))
      expect(doc['@context']).toBeDefined()
    })

    it('also emits dct:identifier as its own literal property, in addition to using it as @id', () => {
      const doc = JSON.parse(exporter.toJSONLD({ 'dct:identifier': 'https://example.com/ds/1' }))
      expect(doc['@id']).toBe('https://example.com/ds/1')
      expect(doc['dct:identifier']).toBe('https://example.com/ds/1')
    })
  })

  describe('toTurtle', () => {
    it('produces valid prefix declarations', () => {
      const result = exporter.toTurtle({})
      expect(result).toContain('@prefix dct:')
      expect(result).toContain('@prefix dcat:')
    })

    it('declares dataset as dcat:Dataset', () => {
      const result = exporter.toTurtle({})
      expect(result).toContain('a dcat:Dataset')
    })

    it('uses URI subject when identifier is a URL', () => {
      const result = exporter.toTurtle({ 'dct:identifier': 'https://example.com/ds/1' })
      expect(result).toContain('<https://example.com/ds/1>')
    })

    it('uses blank node subject when no identifier', () => {
      const result = exporter.toTurtle({})
      expect(result).toContain('_:dataset')
    })

    it('also emits dct:identifier as its own literal property, in addition to using it as the subject', () => {
      const result = exporter.toTurtle({ 'dct:identifier': 'https://example.com/ds/1' })
      expect(result).toContain('<https://example.com/ds/1>')
      expect(result).toContain('dct:identifier "https://example.com/ds/1"')
    })

    it('serializes language map as @lang literals', () => {
      const result = exporter.toTurtle({ 'dct:title': { de: 'Hallo', en: 'Hello' } })
      expect(result).toContain('"Hallo"@de')
      expect(result).toContain('"Hello"@en')
    })

    it('serializes date values with xsd:date type', () => {
      const result = exporter.toTurtle({ 'dct:issued': '2024-01-15' })
      expect(result).toContain('"2024-01-15"^^xsd:date')
    })

    it('serializes URI values as <uri>', () => {
      const result = exporter.toTurtle({ 'dct:publisher': 'https://example.com/org' })
      expect(result).toContain('<https://example.com/org>')
    })

    it('serializes repeatable langstring items', () => {
      const fd = { 'dcat:keyword': [{ value: 'tag1', lang: 'de' }] }
      const result = exporter.toTurtle(fd)
      expect(result).toContain('"tag1"@de')
    })

    it('escapes special characters in literals', () => {
      const result = exporter.toTurtle({ 'dct:description': { en: 'Line1\nLine2' } })
      expect(result).toContain('\\n')
    })

    it('serializes sub-object as blank node', () => {
      const fd = { 'dcat:contactPoint': { 'vcard:fn': 'Jane', 'vcard:hasEmail': 'jane@example.com' } }
      const result = exporter.toTurtle(fd)
      expect(result).toContain('dcat:contactPoint [')
      expect(result).toContain('vcard:fn "Jane"')
    })

    it('emits rdf:type as "a" in sub-object blank node', () => {
      const fd = { 'dct:temporal': { 'rdf:type': 'dct:PeriodOfTime', 'dcat:startDate': '2020-01-01' } }
      const result = exporter.toTurtle(fd)
      expect(result).toContain('a dct:PeriodOfTime')
    })

    it('serializes date sub-fields with ^^xsd:date', () => {
      const fd = { 'dct:temporal': { 'rdf:type': 'dct:PeriodOfTime', 'dcat:startDate': '2002-01-01', 'dcat:endDate': '2024-01-01' } }
      const result = exporter.toTurtle(fd)
      expect(result).toContain('"2002-01-01"^^xsd:date')
      expect(result).toContain('"2024-01-01"^^xsd:date')
    })

    it('serializes WKT geometry with ^^geo:wktLiteral', () => {
      const fd = { 'locn:geometry': 'POLYGON((14.12 46.37, 17.16 46.37, 17.16 49.02, 14.12 49.02, 14.12 46.37))' }
      const result = exporter.toTurtle(fd)
      expect(result).toContain('^^geo:wktLiteral')
      expect(result).toContain('POLYGON(')
    })

    it('serializes WKT inside a sub-object with ^^geo:wktLiteral', () => {
      const fd = { 'dct:spatial': { 'rdf:type': 'dct:Location', 'locn:geometry': 'POINT(16.37 48.21)' } }
      const result = exporter.toTurtle(fd)
      expect(result).toContain('^^geo:wktLiteral')
      expect(result).toContain('POINT(')
    })

    it('includes geo prefix declaration', () => {
      const result = exporter.toTurtle({})
      expect(result).toContain('@prefix geo: <http://www.opengis.net/ont/geosparql#>')
    })
  })

  describe('toRDFXML', () => {
    it('produces a valid XML declaration', () => {
      const result = exporter.toRDFXML({})
      expect(result).toContain('<?xml version="1.0" encoding="UTF-8"?>')
    })

    it('wraps content in rdf:RDF root with namespace declarations', () => {
      const result = exporter.toRDFXML({})
      expect(result).toContain('xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"')
      expect(result).toContain('xmlns:dcat="http://www.w3.org/ns/dcat#"')
      expect(result).toContain('xmlns:dct="http://purl.org/dc/terms/"')
    })

    it('also emits dct:identifier as its own literal property, in addition to using it as rdf:about', () => {
      const result = exporter.toRDFXML({ 'dct:identifier': 'https://example.com/ds/1' })
      expect(result).toContain('<dct:identifier>https://example.com/ds/1</dct:identifier>')
    })

    it('declares dataset as dcat:Dataset with rdf:about', () => {
      const result = exporter.toRDFXML({ 'dct:identifier': 'https://example.com/ds/1' })
      expect(result).toContain('<dcat:Dataset rdf:about="https://example.com/ds/1">')
    })

    it('serializes language map as xml:lang attributes', () => {
      const result = exporter.toRDFXML({ 'dct:title': { de: 'Titel', en: 'Title' } })
      expect(result).toContain('xml:lang="de"')
      expect(result).toContain('>Titel<')
    })

    it('serializes URI values as rdf:resource', () => {
      const result = exporter.toRDFXML({ 'dct:publisher': 'https://example.com/org' })
      expect(result).toContain('rdf:resource="https://example.com/org"')
    })

    it('serializes date values with rdf:datatype xsd:date', () => {
      const result = exporter.toRDFXML({ 'dct:issued': '2024-01-15' })
      expect(result).toContain('rdf:datatype="http://www.w3.org/2001/XMLSchema#date"')
      expect(result).toContain('>2024-01-15<')
    })

    it('serializes sub-object with rdf:type as typed XML element and ^^xsd:date sub-fields', () => {
      const fd = { 'dct:temporal': { 'rdf:type': 'dct:PeriodOfTime', 'dcat:startDate': '2002-01-01', 'dcat:endDate': '2024-01-01' } }
      const result = exporter.toRDFXML(fd)
      expect(result).toContain('<dct:PeriodOfTime>')
      expect(result).toContain('rdf:datatype="http://www.w3.org/2001/XMLSchema#date"')
    })

    it('escapes special XML characters', () => {
      const result = exporter.toRDFXML({ 'dct:description': { en: 'A & B < C' } })
      expect(result).toContain('A &amp; B &lt; C')
    })

    it('serializes WKT geometry with geo:wktLiteral datatype', () => {
      const fd = { 'locn:geometry': 'POLYGON((14.12 46.37, 17.16 46.37, 17.16 49.02, 14.12 49.02, 14.12 46.37))' }
      const result = exporter.toRDFXML(fd)
      expect(result).toContain('rdf:datatype="http://www.opengis.net/ont/geosparql#wktLiteral"')
      expect(result).toContain('POLYGON(')
    })

    it('serializes WKT inside sub-object with geo:wktLiteral datatype', () => {
      const fd = { 'dct:spatial': { 'rdf:type': 'dct:Location', 'locn:geometry': 'POINT(16.37 48.21)' } }
      const result = exporter.toRDFXML(fd)
      expect(result).toContain('rdf:datatype="http://www.opengis.net/ont/geosparql#wktLiteral"')
      expect(result).toContain('POINT(')
    })

    it('omits empty formData gracefully', () => {
      const result = exporter.toRDFXML({})
      expect(result).toContain('<dcat:Dataset>')
      expect(result).toContain('</dcat:Dataset>')
    })
  })

  describe('document prefixes (from the loaded SHACL shape)', () => {
    const dzgPrefixes = { dzg: 'https://data.gv.at/shapes/dcat-ap-at-dzg#' }

    it('toTurtle declares a custom profile prefix alongside the generic defaults', () => {
      const fd = { 'dzg:workingState': 'in Bearbeitung' }
      const result = exporter.toTurtle(fd, 'dzg', 'dcat:Dataset', dzgPrefixes)
      expect(result).toContain('@prefix dzg: <https://data.gv.at/shapes/dcat-ap-at-dzg#> .')
      expect(result).toContain('@prefix dct: <http://purl.org/dc/terms/> .')
      expect(result).toContain('dzg:workingState "in Bearbeitung"')
    })

    it('toRDFXML declares a custom profile prefix alongside the generic defaults', () => {
      const fd = { 'dzg:workingState': 'in Bearbeitung' }
      const result = exporter.toRDFXML(fd, 'dzg', 'dcat:Dataset', dzgPrefixes)
      expect(result).toContain('xmlns:dzg="https://data.gv.at/shapes/dcat-ap-at-dzg#"')
      expect(result).toContain('xmlns:dct="http://purl.org/dc/terms/"')
    })

    it('toJSONLD merges a custom profile prefix into @context', () => {
      const doc = JSON.parse(exporter.toJSONLD({}, 'dzg', 'dcat:Dataset', dzgPrefixes))
      expect(doc['@context'].dzg).toBe('https://data.gv.at/shapes/dcat-ap-at-dzg#')
      expect(doc['@context'].dct).toBe('http://purl.org/dc/terms/')
    })

    it('works with no prefixes argument (backward compatible)', () => {
      expect(() => exporter.toTurtle({})).not.toThrow()
      expect(() => exporter.toRDFXML({})).not.toThrow()
      expect(() => exporter.toJSONLD({})).not.toThrow()
    })
  })

  describe('numeric field datatype tagging (resolved field metadata)', () => {
    const byteSizeField = { 'dcat:byteSize': { type: 'number', datatype: 'xsd:nonNegativeInteger' } }
    const distributionField = {
      'dcat:distribution': { subFields: [{ id: 'dcat:byteSize', type: 'number', datatype: 'xsd:nonNegativeInteger' }] }
    }

    it('toTurtle tags a top-level numeric field with its exact xsd: datatype', () => {
      const result = exporter.toTurtle({ 'dcat:byteSize': 1024 }, 'dzg', 'dcat:Dataset', {}, byteSizeField)
      expect(result).toContain('dcat:byteSize "1024"^^xsd:nonNegativeInteger')
    })

    it('toTurtle tags a numeric sub-field (distribution) with its exact xsd: datatype', () => {
      const fd = { 'dcat:distribution': { 'dcat:byteSize': 1024 } }
      const result = exporter.toTurtle(fd, 'dzg', 'dcat:Dataset', {}, distributionField)
      expect(result).toContain('dcat:byteSize "1024"^^xsd:nonNegativeInteger')
    })

    it('toRDFXML tags a top-level numeric field with its exact xsd: datatype', () => {
      const result = exporter.toRDFXML({ 'dcat:byteSize': 1024 }, 'dzg', 'dcat:Dataset', {}, byteSizeField)
      expect(result).toContain('<dcat:byteSize rdf:datatype="http://www.w3.org/2001/XMLSchema#nonNegativeInteger">1024</dcat:byteSize>')
    })

    it('toRDFXML tags a numeric sub-field (distribution) with its exact xsd: datatype', () => {
      const fd = { 'dcat:distribution': { 'dcat:byteSize': 1024 } }
      const result = exporter.toRDFXML(fd, 'dzg', 'dcat:Dataset', {}, distributionField)
      expect(result).toContain('<dcat:byteSize rdf:datatype="http://www.w3.org/2001/XMLSchema#nonNegativeInteger">1024</dcat:byteSize>')
    })

    it('toJSONLD tags a top-level numeric field with an @type value object', () => {
      const doc = JSON.parse(exporter.toJSONLD({ 'dcat:byteSize': 1024 }, 'dzg', 'dcat:Dataset', {}, byteSizeField))
      expect(doc['dcat:byteSize']).toEqual({ '@value': '1024', '@type': 'xsd:nonNegativeInteger' })
    })

    it('toJSONLD tags a numeric sub-field (distribution) with an @type value object', () => {
      const fd = { 'dcat:distribution': { 'dcat:byteSize': 1024 } }
      const doc = JSON.parse(exporter.toJSONLD(fd, 'dzg', 'dcat:Dataset', {}, distributionField))
      expect(doc['dcat:distribution']['dcat:byteSize']).toEqual({ '@value': '1024', '@type': 'xsd:nonNegativeInteger' })
    })

    it('a non-numeric field is unaffected by field metadata', () => {
      const result = exporter.toTurtle({ 'dct:title': 'Hello' }, 'dzg', 'dcat:Dataset', {}, byteSizeField)
      expect(result).toContain('dct:title "Hello"')
    })

    it('works with no fields argument (backward compatible)', () => {
      expect(() => exporter.toTurtle({ 'dcat:byteSize': 1024 })).not.toThrow()
      expect(() => exporter.toRDFXML({ 'dcat:byteSize': 1024 })).not.toThrow()
      expect(() => exporter.toJSONLD({ 'dcat:byteSize': 1024 })).not.toThrow()
    })
  })
  describe('values typed by their field config (not guessed from the value)', () => {
    const exporter = new RDFExporter()
    const ttl = (data, fields) => exporter.toTurtle(data, 'dcat-ap-3', 'dcat:Dataset', undefined, fields)

    it('text and textarea fields stay plain literals even when the value looks like a URI or a date', () => {
      const out = ttl(
        { 'dcat:version': '2024-03-01', 'adms:versionNotes': 'https://example.at/changelog ist die Quelle' },
        { 'dcat:version': { type: 'text' }, 'adms:versionNotes': { type: 'textarea' } },
      )
      expect(out).toContain('dcat:version "2024-03-01" ;')
      expect(out).toContain('adms:versionNotes "https://example.at/changelog ist die Quelle"')
      expect(out).not.toContain('<https://example.at/changelog')
    })

    it('date fields: xsd:date for a date, xsd:dateTime when a time is included', () => {
      const out = ttl(
        { 'dct:issued': '2024-03-01T10:15:00', 'dct:modified': '2024-03-02' },
        { 'dct:issued': { type: 'date' }, 'dct:modified': { type: 'date' } },
      )
      expect(out).toContain('dct:issued "2024-03-01T10:15:00"^^xsd:dateTime')
      expect(out).toContain('dct:modified "2024-03-02"^^xsd:date')
    })

    it('uri and select fields are IRIs; characters Turtle forbids are percent-encoded instead of breaking the Turtle', () => {
      const out = ttl(
        { 'dcat:landingPage': 'https://example.at/page', 'dcat:theme': ['http://publications.europa.eu/resource/authority/data-theme/REGI'], 'foaf:page': 'https://example.at/a b' },
        { 'dcat:landingPage': { type: 'uri' }, 'dcat:theme': { type: 'multiselect' }, 'foaf:page': { type: 'uri' } },
      )
      expect(out).toContain('dcat:landingPage <https://example.at/page>')
      expect(out).toContain('dcat:theme <http://publications.europa.eu/resource/authority/data-theme/REGI>')
      expect(out).toContain('foaf:page <https://example.at/a%20b>')
    })

    it('a select value that is not an IRI stays a literal', () => {
      const out = ttl({ 'dcat:theme': 'kein iri' }, { 'dcat:theme': { type: 'select' } })
      expect(out).toContain('dcat:theme "kein iri"')
    })

    it('a date where the shape requires an IRI is not mistaken for a phone number', () => {
      const constraints = { shapes: { s: { targetClasses: ['dcat:Dataset'], props: { 'dcat:contactPoint': { nodeKind: 'IRI', datatypes: [], classes: [], nodes: [] } }, value: { nodeKind: null, datatypes: [], classes: [], nodes: [] }, extends: [] } } }
      const out = new RDFExporter().toTurtle({ 'dcat:contactPoint': '2024-01-15' }, 'x', 'dcat:Dataset', {}, {}, constraints)
      expect(out).not.toContain('tel:')
    })

    it('without shape constraints, text fields stay literals (e-mail, media type URL)', () => {
      const out = ttl(
        { 'vcard:hasEmail': 'office@wien.gv.at', 'dcat:mediaType': 'https://www.iana.org/assignments/media-types/text/csv' },
        { 'vcard:hasEmail': { type: 'text' }, 'dcat:mediaType': { type: 'text' } },
      )
      expect(out).toContain('vcard:hasEmail "office@wien.gv.at"')
      expect(out).toContain('dcat:mediaType "https://www.iana.org/assignments/media-types/text/csv"')
    })

    it('without field config the value is still inferred - but never as an IRI containing whitespace', () => {
      const out = ttl({ 'dcat:landingPage': 'https://example.at/page', 'dct:issued': '2024-03-01', 'dct:source': 'https://example.at/a b' }, {})
      expect(out).toContain('dcat:landingPage <https://example.at/page>')
      expect(out).toContain('dct:issued "2024-03-01"^^xsd:date')
      expect(out).toContain('dct:source "https://example.at/a b"')
    })
  })

  describe('values typed by the SHACL shapes (same file the server validates with)', () => {
    const SHAPES = `
@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix dcat: <http://www.w3.org/ns/dcat#> .
@prefix dct: <http://purl.org/dc/terms/> .
@prefix vcard: <http://www.w3.org/2006/vcard/ns#> .
@prefix ex: <http://example.org/shapes/> .

ex:DatasetShape a sh:NodeShape ; sh:targetClass dcat:Dataset ;
  sh:property [ sh:path dct:modified ; sh:or ( [ sh:datatype xsd:date ] [ sh:datatype xsd:dateTime ] ) ] ;
  sh:property [ sh:path dct:issued ; sh:datatype xsd:dateTime ] ;
  sh:property [ sh:path dcat:contactPoint ; sh:class vcard:Kind ] ;
  sh:property [ sh:path dcat:distribution ; sh:node ex:DistributionShape ] .
ex:KindShape a sh:NodeShape ; sh:targetClass vcard:Kind ;
  sh:property [ sh:path vcard:hasEmail ; sh:nodeKind sh:IRI ] ;
  sh:property [ sh:path vcard:hasTelephone ; sh:nodeKind sh:IRI ] ;
  sh:property [ sh:path vcard:fn ; sh:nodeKind sh:Literal ] .
ex:DistributionShape a sh:NodeShape ;
  sh:property [ sh:path dcat:mediaType ; sh:nodeKind sh:IRI ] ;
  sh:property [ sh:path dcat:byteSize ; sh:datatype xsd:nonNegativeInteger ] .
`
    const fields = {
      'dcat:contactPoint': { type: 'object', subFields: [{ id: 'vcard:fn', type: 'text' }, { id: 'vcard:hasEmail', type: 'text' }, { id: 'vcard:hasTelephone', type: 'text' }] },
      'dcat:distribution': { type: 'distribution-editor', subFields: [{ id: 'dcat:mediaType', type: 'text' }, { id: 'dcat:byteSize', type: 'text' }] },
      'dct:modified': { type: 'text' },
      'dct:issued': { type: 'date' },
    }

    it('nested nodes use their class / sh:node shape: e-mail -> mailto:, phone -> tel:, media type -> IRI', async () => {
      const constraints = await extractShapeConstraints(SHAPES)
      const out = new RDFExporter().toTurtle({
        'dcat:contactPoint': { 'rdf:type': 'vcard:Organization', 'vcard:fn': 'https://www.wien.gv.at', 'vcard:hasEmail': 'office@wien.gv.at', 'vcard:hasTelephone': '+43 1 4000 0' },
        'dcat:distribution': [{ 'dcat:mediaType': 'https://www.iana.org/assignments/media-types/text/csv', 'dcat:byteSize': '1024' }],
      }, 'dcat-ap-3', 'dcat:Dataset', undefined, fields, constraints)
      expect(out).toContain('vcard:hasEmail <mailto:office@wien.gv.at>')
      expect(out).toContain('vcard:hasTelephone <tel:+43140000>')
      expect(out).toContain('vcard:fn "https://www.wien.gv.at"')
      expect(out).toContain('dcat:mediaType <https://www.iana.org/assignments/media-types/text/csv>')
      expect(out).toContain('dcat:byteSize "1024"^^xsd:nonNegativeInteger')
    })

    it('datatypes come from the shape, incl. sh:or alternatives - even for a text field', async () => {
      const constraints = await extractShapeConstraints(SHAPES)
      const ex = new RDFExporter()
      const out = (data) => ex.toTurtle(data, 'dcat-ap-3', 'dcat:Dataset', undefined, fields, constraints)
      expect(out({ 'dct:modified': '2024-03-01' })).toContain('dct:modified "2024-03-01"^^xsd:date')
      expect(out({ 'dct:modified': '2024-03-01T10:15:00' })).toContain('dct:modified "2024-03-01T10:15:00"^^xsd:dateTime')
      // Only xsd:dateTime allowed: a plain date becomes midnight of that day.
      expect(out({ 'dct:issued': '2024-03-01' })).toContain('dct:issued "2024-03-01T00:00:00"^^xsd:dateTime')
    })

    it('the resolved config (shapeConstraints) is picked up when passed as the second argument', async () => {
      const config = { rootClass: 'dcat:Dataset', fields, shapeConstraints: await extractShapeConstraints(SHAPES) }
      const out = new RDFExporter().toTurtle({ 'dcat:contactPoint': { 'vcard:hasEmail': 'office@wien.gv.at' } }, config)
      expect(out).toContain('vcard:hasEmail <mailto:office@wien.gv.at>')
    })

    it('with the shipped dzg shapes, a contact e-mail is written as mailto: (dzg requires an IRI)', async () => {
      const ttlShapes = readFileSync(resolve(__dirname, '../../public/shacl/dzg.ttl'), 'utf-8')
      const constraints = await extractShapeConstraints(ttlShapes)
      const out = new RDFExporter().toTurtle(
        { 'dcat:contactPoint': { 'vcard:fn': 'Stadt Wien', 'vcard:hasEmail': 'office@wien.gv.at' } },
        'dzg', 'dcat:Dataset', undefined, fields, constraints,
      )
      expect(out).toContain('vcard:hasEmail <mailto:office@wien.gv.at>')
      expect(out).toContain('vcard:fn "Stadt Wien"')
    })
  })

  describe('sub-objects are serialized recursively, like top-level fields', () => {
    const fields = {
      'dcat:distribution': {
        type: 'distribution-editor',
        subFields: [
          { id: 'dcat:byteSize', type: 'number', datatype: 'xsd:nonNegativeInteger' },
          {
            id: 'dcat:accessService',
            type: 'object',
            subFields: [{ id: 'dcat:byteSize', type: 'number', datatype: 'xsd:nonNegativeInteger' }]
          }
        ]
      }
    }
    const dist = {
      'dcat:byteSize': 0,
      'dcatap:applicableLegislation': ['https://a.org/x', 'https://b.org/y'],
      'dct:title': { de: 'Titel', en: 'Title' },
      'dcat:accessService': {
        'rdf:type': 'dcat:DataService',
        'dcat:endpointURL': 'https://svc.org/e',
        'dcat:byteSize': 7
      }
    }
    const fd = { 'dcat:distribution': [dist] }

    it('keeps the valid value 0 in a sub-field (Turtle, RDF/XML, JSON-LD)', () => {
      expect(exporter.toTurtle(fd, 's', 'dcat:Dataset', {}, fields))
        .toContain('dcat:byteSize "0"^^xsd:nonNegativeInteger')
      expect(exporter.toRDFXML(fd, 's', 'dcat:Dataset', {}, fields))
        .toContain('<dcat:byteSize rdf:datatype="http://www.w3.org/2001/XMLSchema#nonNegativeInteger">0</dcat:byteSize>')
      const doc = JSON.parse(exporter.toJSONLD(fd, 's', 'dcat:Dataset', {}, fields))
      expect(doc['dcat:distribution']['dcat:byteSize']).toEqual({ '@value': '0', '@type': 'xsd:nonNegativeInteger' })
    })

    it('exports a multiple:true sub-field as separate values, not one comma-joined literal', () => {
      const ttl = exporter.toTurtle(fd, 's', 'dcat:Dataset', {}, fields)
      expect(ttl).toContain('dcatap:applicableLegislation <https://a.org/x>, <https://b.org/y>')
      expect(ttl).not.toContain('a.org/x,https')
      const xml = exporter.toRDFXML(fd, 's', 'dcat:Dataset', {}, fields)
      expect(xml).toContain('<dcatap:applicableLegislation rdf:resource="https://a.org/x"/>')
      expect(xml).toContain('<dcatap:applicableLegislation rdf:resource="https://b.org/y"/>')
      const doc = JSON.parse(exporter.toJSONLD(fd, 's', 'dcat:Dataset', {}, fields))
      expect(doc['dcat:distribution']['dcatap:applicableLegislation']).toEqual([{ '@id': 'https://a.org/x' }, { '@id': 'https://b.org/y' }])
    })

    it('exports a langstring sub-field as language-tagged literals, not "[object Object]"', () => {
      const ttl = exporter.toTurtle(fd, 's', 'dcat:Dataset', {}, fields)
      expect(ttl).toContain('dct:title "Titel"@de, "Title"@en')
      expect(ttl).not.toContain('[object Object]')
      const xml = exporter.toRDFXML(fd, 's', 'dcat:Dataset', {}, fields)
      expect(xml).toContain('<dct:title xml:lang="de">Titel</dct:title>')
      expect(xml).not.toContain('[object Object]')
      const doc = JSON.parse(exporter.toJSONLD(fd, 's', 'dcat:Dataset', {}, fields))
      expect(doc['dcat:distribution']['dct:title']).toEqual({ de: 'Titel', en: 'Title' })
    })

    it('exports a nested object sub-field as a nested blank node, with @type and typed numbers', () => {
      const ttl = exporter.toTurtle(fd, 's', 'dcat:Dataset', {}, fields)
      expect(ttl).toContain('dcat:accessService [')
      expect(ttl).toContain('a dcat:DataService')
      expect(ttl).toContain('dcat:endpointURL <https://svc.org/e>')
      expect(ttl).toContain('dcat:byteSize "7"^^xsd:nonNegativeInteger')
      expect(ttl).not.toContain('[object Object]')
      const xml = exporter.toRDFXML(fd, 's', 'dcat:Dataset', {}, fields)
      expect(xml).toContain('<dcat:DataService>')
      expect(xml).toContain('<dcat:endpointURL rdf:resource="https://svc.org/e"/>')
      const doc = JSON.parse(exporter.toJSONLD(fd, 's', 'dcat:Dataset', {}, fields))
      const svc = doc['dcat:distribution']['dcat:accessService']
      expect(svc['@type']).toBe('dcat:DataService')
      expect(svc['rdf:type']).toBeUndefined()
      expect(svc['dcat:endpointURL']).toEqual({ '@id': 'https://svc.org/e' })
      expect(svc['dcat:byteSize']).toEqual({ '@value': '7', '@type': 'xsd:nonNegativeInteger' })
    })

    it('omits a sub-object that has no non-empty properties', () => {
      const empty = { 'dcat:distribution': [{ 'dcat:byteSize': '', 'dct:title': { de: '', en: '' } }] }
      expect(exporter.toTurtle(empty)).not.toContain('dcat:distribution')
      expect(exporter.toRDFXML(empty)).not.toContain('dcat:distribution')
      expect(JSON.parse(exporter.toJSONLD(empty))['dcat:distribution']).toBeUndefined()
    })
  })
  describe('resolved config object as the second argument (documented host usage)', () => {
    const config = {
      rootClass: 'dcat:Catalog',
      prefixes: { dzg: 'https://data.gv.at/shapes/dcat-ap-at-dzg#' },
      fields: {
        'dcat:byteSize': { type: 'number', datatype: 'xsd:nonNegativeInteger' },
        'dcat:distribution': {
          type: 'distribution-editor',
          subFields: [{ id: 'dcat:byteSize', type: 'number', datatype: 'xsd:nonNegativeInteger' }]
        }
      }
    }
    const fd = {
      'dcat:byteSize': 1,
      'dzg:workingState': 'x',
      'dcat:distribution': [{ 'dcat:accessURL': 'https://x.org/a', 'dcat:byteSize': 1 }]
    }

    it('toTurtle takes rootClass, prefixes and numeric datatypes from the config', () => {
      const ttl = exporter.toTurtle(fd, config)
      expect(ttl).toContain('a dcat:Catalog')
      expect(ttl).toContain('@prefix dzg: <https://data.gv.at/shapes/dcat-ap-at-dzg#> .')
      expect(ttl.match(/dcat:byteSize "1"\^\^xsd:nonNegativeInteger/g)).toHaveLength(2)
    })

    it('toRDFXML takes rootClass, prefixes and numeric datatypes from the config', () => {
      const xml = exporter.toRDFXML(fd, config)
      expect(xml).toContain('<dcat:Catalog>')
      expect(xml).toContain('xmlns:dzg="https://data.gv.at/shapes/dcat-ap-at-dzg#"')
      expect(xml.match(/XMLSchema#nonNegativeInteger">1<\/dcat:byteSize>/g)).toHaveLength(2)
    })

    it('toJSONLD takes rootClass, prefixes and numeric datatypes from the config', () => {
      const doc = JSON.parse(exporter.toJSONLD(fd, config))
      expect(doc['@type']).toBe('dcat:Catalog')
      expect(doc['@context'].dzg).toBe('https://data.gv.at/shapes/dcat-ap-at-dzg#')
      expect(doc['dcat:byteSize']).toEqual({ '@value': '1', '@type': 'xsd:nonNegativeInteger' })
      expect(doc['dcat:distribution']['dcat:byteSize']).toEqual({ '@value': '1', '@type': 'xsd:nonNegativeInteger' })
    })

    it('a config without rootClass falls back to dcat:Dataset', () => {
      expect(exporter.toTurtle({}, { fields: {} })).toContain('a dcat:Dataset')
    })
  })
  describe('warning when called without field metadata', () => {
    const load = async () => {
      vi.resetModules()
      return new (await import('../../src/services/RDFExporter.js')).RDFExporter()
    }

    it('warns once, naming the fix, when data is exported without fields', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const ex = await load()
      ex.toTurtle({ 'dcat:byteSize': 1 })
      ex.toRDFXML({ 'dcat:byteSize': 1 }, 'dzg')
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0][0]).toContain('exporter.toTurtle(formData, formConfig)')
      warn.mockRestore()
    })

    it('does not warn when fields are passed, or when there is no data', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const ex = await load()
      ex.toTurtle({ 'dcat:byteSize': 1 }, { fields: {} })
      ex.toTurtle({ 'dcat:byteSize': 1 }, 'dzg', 'dcat:Dataset', {}, {})
      ex.toTurtle({})
      expect(warn).not.toHaveBeenCalled()
      warn.mockRestore()
    })
  })
})
