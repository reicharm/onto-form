import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(__dirname, '../../..')

// Every standard that ships with the package, discovered from the files —
// so a newly added profile is covered without touching any test.
export function bundledStandards() {
  return fs.readdirSync(path.join(root, 'public/config'))
    .map(f => /^ui-config\.(.+)\.json$/.exec(f)?.[1])
    .filter(Boolean)
    .sort()
}

export function readUiConfig(id) {
  return JSON.parse(fs.readFileSync(path.join(root, `public/config/ui-config.${id}.json`), 'utf8'))
}

// fetch() that serves public/ from disk; anything else (remote vocabularies, ...) is unreachable,
// like an offline host or a blocked network.
export function installDiskFetch() {
  global.fetch = async (url) => {
    const m = String(url).match(/^(?:\/|\.\/)?(?:[^?#]*?\/)?(shacl|config|vocabularies|translations)\/([^?#/]+)$/)
    const file = m && !/^[a-z][a-z0-9+.-]*:\/\//i.test(String(url)) ? path.join(root, 'public', m[1], m[2]) : null
    if (file && fs.existsSync(file)) {
      const text = fs.readFileSync(file, 'utf8')
      return { ok: true, status: 200, headers: new Map(), text: async () => text, json: async () => JSON.parse(text) }
    }
    return { ok: false, status: 404, headers: new Map(), text: async () => '', json: async () => ({}) }
  }
}

const POLYGON = 'POLYGON((14.1 46.4, 17.2 46.4, 17.2 49, 14.1 49, 14.1 46.4))'

// A plausible, valid value for a field, in the form the form stores it —
// for every field type the library produces, recursing into sub-fields.
const PATTERN_SAMPLES = ['http://data.europa.eu/eli/reg_impl/2023/138/oj', 'https://www.ris.bka.gv.at/eli/bgbl/i/2000/163', 'https://example.org/sample']

export function sampleValue(field) {
  const wrap = (v) => (field.multiple ? [v] : v)
  switch (field.type) {
    case 'langstring':
      return field.multiple ? [{ value: 'Text', lang: 'de' }, { value: 'Text', lang: 'en' }] : { de: 'Text', en: 'Text' }
    case 'multiselect':
      return [field.options?.[0]?.value ?? 'https://example.org/concept/1']
    case 'distribution-editor':
      return [{ 'rdf:type': 'dcat:Distribution', ...sampleObject(field.subFields || []) }]
    case 'object':
      return { ...(field.rdfType ? { 'rdf:type': field.rdfType } : {}), ...sampleObject(field.subFields || []) }
    case 'select':
    case 'searchselect':
      return wrap(field.options?.[0]?.value ?? 'https://example.org/concept/1')
    case 'number': {
      const integer = /integer|long|int|short|byte/i.test(field.datatype || '')
      return wrap(integer ? 5 : 2.5)
    }
    case 'date':
      return wrap('2024-01-15')
    case 'map':
      return wrap(POLYGON)
    case 'uri': {
      if (field.validate === 'isEmail') return wrap('info@example.org')
      // A field that only claims some values of its property (valuePattern,
      // see config/fieldPaths.js) needs a value that matches.
      if (field.valuePattern) {
        const match = PATTERN_SAMPLES.find(v => new RegExp(field.valuePattern).test(v))
        if (!match) throw new Error(`No sample value matches valuePattern ${field.valuePattern} - add one to PATTERN_SAMPLES`)
        return wrap(match)
      }
      const prefix = field.transform === 'uriSuffix' ? field.transformOptions?.prefix || 'https://example.org/' : 'https://example.org/'
      return wrap(`${prefix}sample`)
    }
    default:
      if (field.validate === 'isEmail') return wrap('info@example.org')
      if (field.validate === 'isURI') return wrap('https://example.org/sample')
      if (field.validate === 'isDate') return wrap('2024-01-15')
      if (field.validate === 'isWKTorGeoJSON') return wrap(POLYGON)
      return wrap('Beispieltext')
  }
}

export function sampleObject(subFields) {
  const out = {}
  for (const sf of subFields) {
    if (sf.id === 'rdf:type') { out['rdf:type'] = sf.options?.[0]?.value ?? sf.defaultValue; continue }
    out[sf.id] = sampleValue(sf)
  }
  return out
}

export function sampleFormData(config) {
  const data = {}
  for (const [id, field] of Object.entries(config.fields)) data[id] = sampleValue(field)
  return data
}

// Every field, including nested sub-fields, with a path for readable messages
export function* walkFields(fields, prefix = '') {
  for (const [key, field] of Array.isArray(fields) ? fields.map(f => [f.id, f]) : Object.entries(fields)) {
    const p = prefix ? `${prefix} > ${key}` : key
    yield [p, field]
    if (field.subFields?.length) yield* walkFields(field.subFields, p)
  }
}
