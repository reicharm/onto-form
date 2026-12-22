import { describe, it, expect, vi } from 'vitest'
import { Parser } from 'n3'
import jsonld from 'jsonld'
import { RDFExporter } from '../../src/services/RDFExporter.js'
import { RDFImporter } from '../../src/services/RDFImporter.js'

// The export must be valid RDF whatever users type, and the import must cope
// with whatever documents hosts feed it. Outputs are checked with independent
// parsers (n3, DOMParser, jsonld), not just by string matching.

const exporter = new RDFExporter()
const importer = new RDFImporter()

const fields = {
  'dct:title': { id: 'dct:title', type: 'text' },
  'dct:description': { id: 'dct:description', type: 'langstring' },
  'dcat:keyword': { id: 'dcat:keyword', type: 'langstring', multiple: true },
  'dcat:byteSize': { id: 'dcat:byteSize', type: 'number', datatype: 'xsd:nonNegativeInteger' },
  'dcat:contactPoint': { id: 'dcat:contactPoint', type: 'object', subFields: [{ id: 'vcard:fn', type: 'text' }] }
}
const config = { fields }

const parseTurtle = (t) => new Parser().parse(t)
const parseXml = (x) => {
  const doc = new DOMParser().parseFromString(x, 'application/xml')
  const err = doc.getElementsByTagName('parsererror')[0]
  if (err) throw new Error(err.textContent)
  return doc
}
async function assertValidEverywhere(data, cfg = fields) {
  const ttl = exporter.toTurtle(data, { fields: cfg })
  const xml = exporter.toRDFXML(data, { fields: cfg })
  const ld = exporter.toJSONLD(data, { fields: cfg })
  expect(() => parseTurtle(ttl), 'Turtle').not.toThrow()
  expect(() => parseXml(xml), 'RDF/XML').not.toThrow()
  await expect(jsonld.expand(JSON.parse(ld)), 'JSON-LD').resolves.toBeDefined()
  return { ttl, xml, ld }
}

describe('text a user can type', () => {
  const texts = {
    'quotes': 'He said "hi" and \'bye\'',
    'backslashes': 'C:\\temp\\new and a trailing backslash\\',
    'newlines': 'line1\nline2\r\nline3',
    'tabs': 'a\tb',
    'markup': '<b>bold</b> & <script>alert(1)</script> ]]> &amp; &#x41;',
    'unicode': 'Grüße ✓ 日本語 😀 \u{1F1E6}\u{1F1F9}',
    'surrounding spaces': '  padded  ',
    'looks like Turtle': '" ; dct:title "injected',
    'a very long text': 'x'.repeat(200000)
  }

  it.each(Object.entries(texts))('%s survives export and import in every format, unchanged', async (_name, text) => {
    const data = { 'dct:title': text, 'dct:description': { de: text }, 'dcat:contactPoint': { 'vcard:fn': text } }
    const { ttl, xml, ld } = await assertValidEverywhere(data)
    const back = [await importer.fromTurtle(ttl, config), importer.fromRDFXML(xml, config), importer.fromJSONLD(ld, config)]
    for (const [i, b] of back.entries()) {
      // XML collapses \r\n to \n by specification; everything else must be exact
      const norm = (s) => (i === 1 ? s.replace(/\r\n/g, '\n') : s)
      expect(b['dct:title'], `format ${i}`).toBe(norm(text))
      expect(b['dct:description'].de).toBe(norm(text))
      expect(b['dcat:contactPoint']['vcard:fn']).toBe(norm(text))
    }
  })

  it('does not let a value break out of its literal (Turtle / XML injection)', async () => {
    const data = { 'dct:title': '"; dct:creator <http://evil.example/> ; dct:title "', 'dcat:keyword': [{ value: '</dct:title><dct:creator>x</dct:creator>', lang: 'de' }] }
    const { ttl, xml } = await assertValidEverywhere(data)
    const quads = parseTurtle(ttl)
    expect(quads.filter(q => q.predicate.value.endsWith('creator'))).toEqual([])
    expect(parseXml(xml).getElementsByTagNameNS('http://purl.org/dc/terms/', 'creator').length).toBe(0)
  })

  it.each([
    ['NUL', '\u0000'], ['backspace', '\u0008'], ['vertical tab', '\u000b'], ['unit separator', '\u001f'], ['non-character', '\uffff']
  ])('control character (%s) cannot make any export invalid', async (_n, ch) => {
    await assertValidEverywhere({ 'dct:title': `a${ch}b`, 'dct:description': { de: `a${ch}b` }, 'dcat:keyword': [{ value: `a${ch}b`, lang: 'de' }] })
  })
})

describe('language tags', () => {
  it.each(['de', 'de-AT', 'en-GB', 'zh-Hans-CN', 'DE', 'sr-Latn-RS'])('keeps the valid tag "%s"', async (lang) => {
    const { ttl } = await assertValidEverywhere({ 'dct:description': { [lang]: 'x' }, 'dcat:keyword': [{ value: 'k', lang }] })
    expect(parseTurtle(ttl).some(q => q.object.language?.toLowerCase() === lang.toLowerCase())).toBe(true)
  })

  it.each(['de_AT', 'x"y', '<script>', 'de-', ' de', 'a b', '', '12345678901'])('turns the invalid tag %j into a plain literal instead of an invalid document', async (lang) => {
    await assertValidEverywhere({ 'dct:description': { [lang]: 'x' }, 'dcat:keyword': [{ value: 'k', lang }] })
  })
})

describe('values that merely look like something else', () => {
  const typeOfTitle = (ttl) => parseTurtle(ttl).find(q => q.predicate.value.endsWith('title')).object

  it.each([
    '2024-01-01 Sitzung', '2024-13-45', '2024-02-31', '20240101', '2024-1-1', 'ab2024-01-01'
  ])('text %j is a plain string, not an xsd:date', (text) => {
    const o = typeOfTitle(exporter.toTurtle({ 'dct:title': text }, { fields }))
    expect(o.termType).toBe('Literal')
    expect(o.datatype.value).toBe('http://www.w3.org/2001/XMLSchema#string')
  })

  it.each([
    'Hinweis: Daten vorläufig', 'Note: see below', 'Achtung: http://x.org gilt', 'ratio 3:4', 'a:b', 'Kontakt: info@example.org', 'C:\\temp\\new'
  ])('text %j is a plain string, not an IRI', async (text) => {
    const { ttl, xml, ld } = await assertValidEverywhere({ 'dcat:mediaType': text })
    expect(parseTurtle(ttl).find(q => q.predicate.value.endsWith('mediaType')).object.termType).toBe('Literal')
    expect(xml).not.toContain('rdf:resource')
    expect(JSON.parse(ld)['dcat:mediaType']).toBe(text)
  })

  it('still recognises real dates, date-times, IRIs and WKT', () => {
    const q = parseTurtle(exporter.toTurtle({
      'dct:issued': '2024-02-29', 'dct:modified': '2024-06-19T10:30:00Z',
      'dct:license': 'https://creativecommons.org/licenses/by/4.0/', 'dct:publisher': 'urn:uuid:123e4567-e89b-12d3-a456-426614174000',
      'locn:geometry': 'POINT(16.37 48.21)'
    }, { fields: {} }))
    const by = (p) => q.find(x => x.predicate.value.endsWith(p)).object
    expect(by('issued').datatype.value).toMatch(/#date$/)
    expect(by('modified').datatype.value).toMatch(/#dateTime$/)
    expect(by('license').termType).toBe('NamedNode')
    expect(by('publisher').termType).toBe('NamedNode')
    expect(by('geometry').datatype.value).toMatch(/wktLiteral$/)
  })

  it('percent-encodes characters that may not appear in an IRI, in a field the config says is a URI', async () => {
    const cfg = { 'dct:license': { id: 'dct:license', type: 'uri' } }
    const { ttl, xml, ld } = await assertValidEverywhere({ 'dct:license': 'http://example.org/a b/<c>"d"{e}|f' }, cfg)
    const o = parseTurtle(ttl).find(q => q.predicate.value.endsWith('license')).object
    expect(o.termType).toBe('NamedNode')
    expect(o.value).toBe('http://example.org/a%20b/%3Cc%3E%22d%22%7Be%7D%7Cf')
    expect(xml).toContain('rdf:resource="http://example.org/a%20b/%3Cc%3E%22d%22%7Be%7D%7Cf"')
    expect(JSON.parse(ld)['dct:license']).toEqual({ '@id': o.value })
  })

  it('without field metadata, a value with characters that cannot be in an IRI stays plain text', async () => {
    const { ttl } = await assertValidEverywhere({ 'dct:license': 'http://example.org/a b' })
    expect(parseTurtle(ttl).find(q => q.predicate.value.endsWith('license')).object.termType).toBe('Literal')
  })
})

describe('numbers', () => {
  const typed = (v) => exporter.toTurtle({ 'dcat:byteSize': v }, { fields })

  it.each([[0, '0'], [-0, '0'], [5, '5'], [1e21, '1000000000000000000000'], [123456789012, '123456789012']])('writes %s as the plain lexical form %s', (v, lexical) => {
    expect(typed(v)).toContain(`"${lexical}"^^xsd:nonNegativeInteger`)
  })

  it.each([NaN, Infinity, -Infinity])('leaves out %s, which has no xsd lexical form, instead of writing an invalid literal', async (v) => {
    const ttl = typed(v)
    expect(ttl).not.toContain('byteSize')
    expect(() => parseTurtle(ttl)).not.toThrow()
  })
})

describe('keys that are not valid property names', () => {
  it('skips them instead of writing an invalid document', async () => {
    const data = { 'dct:title': 'ok', 'no prefix': 'x', plain: 'y', 'bad name:x': 'z', 'dct:': 'w', ':local': 'v', '': 'u', 'dct:a b': 't' }
    const { ttl, xml, ld } = await assertValidEverywhere(data)
    expect(parseTurtle(ttl).map(q => q.predicate.value).filter(p => p.includes('dcterms') || p.endsWith('title'))).toHaveLength(1)
    expect(xml).not.toContain('no prefix')
    expect(Object.keys(JSON.parse(ld)).filter(k => !k.startsWith('@'))).toEqual(['dct:title'])
  })

  it('accepts a property written as a full IRI, with or without angle brackets, in every format', async () => {
    const data = { '<http://data.europa.eu/s66#statUnit>': 'https://example.org/unit', 'http://example.org/ns/custom': 'v', 'https://example.org/other#thing': 'w' }
    const { ttl, xml, ld } = await assertValidEverywhere(data)
    const preds = parseTurtle(ttl).map(q => q.predicate.value)
    expect(preds).toEqual(expect.arrayContaining(['http://data.europa.eu/s66#statUnit', 'http://example.org/ns/custom', 'https://example.org/other#thing']))
    const xmlDoc = parseXml(xml)
    expect(xmlDoc.getElementsByTagNameNS('http://data.europa.eu/s66#', 'statUnit').length).toBe(1)
    expect(xmlDoc.getElementsByTagNameNS('http://example.org/ns/', 'custom').length).toBe(1)
    const expanded = (await jsonld.expand(JSON.parse(ld)))[0]
    expect(Object.keys(expanded)).toEqual(expect.arrayContaining(['http://data.europa.eu/s66#statUnit', 'http://example.org/ns/custom']))
  })

  it('warns about a prefix that is declared nowhere, once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    exporter.toTurtle({ 'zzz:thing': 'a' }, { fields })
    exporter.toTurtle({ 'zzz:thing': 'a' }, { fields })
    expect(warn.mock.calls.filter(c => String(c[0]).includes('"zzz:"'))).toHaveLength(1)
    warn.mockRestore()
  })
})

describe('odd data structures', () => {
  it('exports empty and nested-empty values as nothing', async () => {
    const data = { 'dct:title': '', 'dct:description': {}, 'dcat:keyword': [], 'dcat:contactPoint': { 'vcard:fn': '' }, 'dct:issued': null, 'dct:modified': undefined, 'dct:spatial': [[], [null, '']] }
    const { ttl } = await assertValidEverywhere(data)
    expect(parseTurtle(ttl).filter(q => !q.predicate.value.endsWith('#type'))).toEqual([])
  })

  it('handles an array of arrays and mixed arrays', async () => {
    await assertValidEverywhere({ 'dct:subject': [['https://a.org/1'], 'https://a.org/2', { value: 'x', lang: 'de' }, 5, true] })
  })

  it('does not choke on circular data', () => {
    const a = { 'vcard:fn': 'x' }
    a['dcat:contactPoint'] = a
    expect(() => exporter.toTurtle({ 'dcat:contactPoint': a }, { fields })).not.toThrow()
  })

  it('handles a few hundred distributions in reasonable time, and reads them back', async () => {
    const dists = Array.from({ length: 500 }, (_, i) => ({ 'rdf:type': 'dcat:Distribution', 'dcat:accessURL': `https://example.org/d/${i}`, 'dct:title': `Titel ${i}` }))
    const cfg = { 'dcat:distribution': { id: 'dcat:distribution', type: 'distribution-editor', subFields: [{ id: 'dcat:accessURL', type: 'uri' }, { id: 'dct:title', type: 'text' }] } }
    const t0 = Date.now()
    const ttl = exporter.toTurtle({ 'dcat:distribution': dists }, { fields: cfg })
    const back = await importer.fromTurtle(ttl, { fields: cfg })
    expect(back['dcat:distribution']).toHaveLength(500)
    expect(Date.now() - t0).toBeLessThan(5000)
  })
})

describe('importing hostile or broken documents', () => {
  it('prototype pollution through __proto__ / constructor keys does nothing', async () => {
    const polluted = '{"__proto__": {"polluted": "yes"}, "dct:title": "ok", "constructor": {"prototype": {"polluted": "yes"}}, "dcat:contactPoint": {"__proto__": {"polluted": "yes"}, "vcard:fn": "n"}}'
    const out = importer.fromJSONLD(polluted, config)
    expect(out['dct:title']).toBe('ok')
    expect({}.polluted).toBeUndefined()
    const data = JSON.parse(polluted)
    expect(() => exporter.toTurtle(data, { fields })).not.toThrow()
    expect({}.polluted).toBeUndefined()
  })

  it.each([
    ['empty string', ''], ['not JSON', '<html>'], ['null', 'null'], ['a number', '42'], ['a string', '"x"'], ['an array', '[]'], ['an array of nulls', '[null, 1]']
  ])('JSON-LD that is %s fails with a clear error or yields no data, never a TypeError', (_n, text) => {
    let result, error
    try { result = importer.fromJSONLD(text, config) } catch (e) { error = e }
    if (error) expect(error).not.toBeInstanceOf(TypeError)
    else expect(result).toEqual({})
  })

  it('JSON-LD @graph with null / non-object entries is read as far as possible', () => {
    const out = importer.fromJSONLD(JSON.stringify({ '@graph': [null, 1, 'x', { '@type': 'dcat:Dataset', 'dct:title': 'T' }] }), config)
    expect(out['dct:title']).toBe('T')
  })

  it('JSON-LD @list and @set wrappers are unwrapped', () => {
    const cfg = { fields: { 'dcat:keyword': { id: 'dcat:keyword', type: 'text', multiple: true } } }
    expect(importer.fromJSONLD(JSON.stringify({ 'dcat:keyword': { '@set': ['a', 'b'] } }), cfg)['dcat:keyword']).toEqual(['a', 'b'])
    expect(importer.fromJSONLD(JSON.stringify({ 'dcat:keyword': { '@list': ['a', 'b'] } }), cfg)['dcat:keyword']).toEqual(['a', 'b'])
  })

  it('JSON-LD with a remote @context still imports documents that use full IRIs', () => {
    const doc = { '@context': 'https://example.org/context.jsonld', 'http://purl.org/dc/terms/title': 'T' }
    expect(importer.fromJSONLD(JSON.stringify(doc), config)['dct:title']).toBe('T')
  })

  it('JSON-LD in expanded form (full IRIs, arrays of value objects) imports', () => {
    const doc = [{ '@type': ['http://www.w3.org/ns/dcat#Dataset'], 'http://purl.org/dc/terms/title': [{ '@value': 'T', '@language': 'de' }] }]
    expect(importer.fromJSONLD(JSON.stringify({ '@graph': doc }), { fields: { 'dct:title': { id: 'dct:title', type: 'langstring' } } })['dct:title']).toEqual({ de: 'T' })
  })

  it.each([['an empty string', ''], ['only prefixes', '@prefix dct: <http://purl.org/dc/terms/> .']])('Turtle that is %s gives no data', async (_n, text) => {
    expect(await importer.fromTurtle(text, config)).toEqual({})
  })

  it('Turtle with a syntax error rejects with the line in the message', async () => {
    await expect(importer.fromTurtle('<a> <b> "unterminated .', config)).rejects.toThrow(/line 1/i)
  })

  it.each([['an empty string', ''], ['not XML', 'hello'], ['a truncated document', '<rdf:RDF']])('RDF/XML that is %s throws', (_n, text) => {
    expect(() => importer.fromRDFXML(text, config)).toThrow()
  })

  it('RDF/XML never reads external entities', () => {
    const xml = `<?xml version="1.0"?><!DOCTYPE r [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>
      <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:dcat="http://www.w3.org/ns/dcat#" xmlns:dct="http://purl.org/dc/terms/">
        <dcat:Dataset><dct:title>&xxe;</dct:title></dcat:Dataset></rdf:RDF>`
    let out
    try { out = importer.fromRDFXML(xml, config) } catch { out = {} }
    expect(JSON.stringify(out)).not.toMatch(/root:|\/bin\//)
  })

  it('deeply nested JSON-LD is read without a stack overflow', () => {
    let node = { 'vcard:fn': 'leaf' }
    for (let i = 0; i < 200; i++) node = { 'vcard:hasCustom': node }
    expect(() => importer.fromJSONLD(JSON.stringify({ 'dcat:contactPoint': node }), config)).not.toThrow()
  })
})
