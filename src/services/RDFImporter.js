import { Parser } from 'n3'
import { fieldValidators } from '../config/fieldValidators.js'
import { expandIRI } from './rdfUtils.js'
import { applyEncode } from '../config/fieldTransforms.js'
import { isURI } from './rdfTypeUtils.js'

const PREFIXES = {
  rdf:    'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  dct:    'http://purl.org/dc/terms/',
  dcat:   'http://www.w3.org/ns/dcat#',
  dcatap: 'http://data.europa.eu/r5r/',
  foaf:   'http://xmlns.com/foaf/0.1/',
  vcard:  'http://www.w3.org/2006/vcard/ns#',
  skos:   'http://www.w3.org/2004/02/skos/core#',
  xsd:    'http://www.w3.org/2001/XMLSchema#',
  rdfs:   'http://www.w3.org/2000/01/rdf-schema#',
  geo:    'http://www.opengis.net/ont/geosparql#',
  locn:   'http://www.w3.org/ns/locn#',
  odrl:   'http://www.w3.org/ns/odrl/2/',
  adms:   'http://www.w3.org/ns/adms#',
  prov:   'http://www.w3.org/ns/prov#',
  spdx:   'http://spdx.org/rdf/terms#',
  time:   'http://www.w3.org/2006/time#',
  eli:    'http://data.europa.eu/eli/ontology#',
  dcatapatdmp: 'http://dcat-ap.at/dev/dmp/',
}

const RDF_NS   = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'
const RDF_TYPE = `${RDF_NS}type`
const XML_NS   = 'http://www.w3.org/XML/1998/namespace'

// Fallback distribution sub-field definitions, used only when the field config
// carries no subFields of its own (hand-built configs); real UI configs and
// SHACL-derived configs always provide them.
const DISTRIBUTION_FIELDS = [
  'dcat:accessURL', 'dcat:downloadURL',
  'dct:title', 'dct:description',
  'dct:format', 'dcat:mediaType',
  'dct:license', 'dcatap:availability',
  'dct:issued', 'dct:modified',
]

const DEFAULT_DISTRIBUTION_SUBFIELDS = DISTRIBUTION_FIELDS.map(id => ({
  id,
  type: id === 'dct:issued' || id === 'dct:modified' ? 'date' : 'text'
}))

// Normalize sub-field values that use special URI schemes
const SUBFIELD_CLEAN = {
  'vcard:hasEmail': v => v.startsWith('mailto:') ? v.slice(7) : v,
  'foaf:mbox':      v => v.startsWith('mailto:') ? v.slice(7) : v,
}

// ── Intermediate model ────────────────────────────────────────────────────────
// Each format parser (JSON-LD / Turtle / RDF/XML) turns its input into the
// same neutral tree of objects, and one recursive, config-driven function
// (_toFormValue / _nodeToObject) turns that tree into form data. This mirrors
// RDFExporter, so top-level fields and sub-objects of any depth are handled by
// the same code:
//   { kind: 'literal', value, lang, datatype }
//   { kind: 'iri' | 'bnode', value, resolve?: () => ({ type?, props: Map<pred, obj[]> }) }

const literal = (value, extra = {}) => ({ kind: 'literal', value, lang: '', datatype: '', ...extra })

const pushProp = (props, pred, objs) => {
  if (!objs.length) return
  if (!props.has(pred)) props.set(pred, [])
  props.get(pred).push(...objs)
}

// Compaction table: the loaded SHACL document's own prefixes (config.prefixes)
// win over the built-in defaults, so a profile's prefix names are the ones
// that end up matching its field ids (e.g. dzg:, dcatat:, erh:).
function buildNs(config) {
  return [...Object.entries(config?.prefixes || {}), ...Object.entries(PREFIXES)]
}

export class RDFImporter {
  fromJSONLD(text, config) {
    const parsed = JSON.parse(text)
    const ns = buildNs(config)

    // Unwrap @graph: find the root-class node and build a lookup table for sub-nodes
    let doc = parsed
    let graphIndex = {}
    if (Array.isArray(parsed['@graph'])) {
      for (const node of parsed['@graph']) {
        if (node['@id']) graphIndex[node['@id']] = node
      }
      const rootClass = config?.rootClass || 'dcat:Dataset'
      const ROOT_TYPES = [rootClass, expandIRI(rootClass, config?.prefixes)]
      const isRoot = (node) => {
        const t = node['@type']
        const types = Array.isArray(t) ? t : t ? [t] : []
        return types.some(x => ROOT_TYPES.includes(x))
      }
      doc = parsed['@graph'].find(isRoot)
        ?? parsed['@graph'].find(n => {
          const t = n['@type']
          const types = Array.isArray(t) ? t : t ? [t] : []
          return !types.some(x => x === 'rdfs:Resource' || x.endsWith('#Resource') || x.endsWith('/Resource'))
        })
        ?? parsed['@graph'][0]
        ?? parsed
    }

    // Prefixes declared by the document's own @context, so compact keys that use
    // a different alias than the config (dcterms:title) still resolve.
    const ctxPrefixes = {}
    for (const c of [].concat(parsed['@context'] ?? [])) {
      if (!c || typeof c !== 'object') continue
      for (const [k, v] of Object.entries(c)) {
        if (typeof v === 'string' && !k.startsWith('@') && !k.includes(':') && /^(https?:|urn:)/.test(v)) ctxPrefixes[k] = v
      }
    }

    // Normalise a key/type that may be a full URI or a context-alias CURIE to
    // the config's prefixed form
    const toKey = (k) => {
      if (k.startsWith('@')) return k
      const m = /^([^:/]+):(.+)$/.exec(k)
      if (m && ctxPrefixes[m[1]]) k = ctxPrefixes[m[1]] + m[2]
      return k.startsWith('http') ? this._toPrefixed(k, ns) : k
    }

    // Inline @id references to their full objects from the graph index.
    // External URIs not in the graph ({"@id": "https://..."}) become plain strings.
    // `seen` guards against cyclic references (e.g. a node pointing back to itself
    // or to an ancestor) which would otherwise recurse infinitely.
    const inlineRefs = (val, seen = new Set()) => {
      if (Array.isArray(val)) return val.map(v => inlineRefs(v, seen))
      if (val && typeof val === 'object') {
        const keys = Object.keys(val)
        if (keys.length === 1 && val['@id']) {
          // Known blank/named node → inline recursively, unless already on the path
          if (graphIndex[val['@id']] && !seen.has(val['@id'])) {
            return inlineRefs(graphIndex[val['@id']], new Set(seen).add(val['@id']))
          }
          // External URI reference, or a cycle back to an already-visited node → plain string
          return val['@id']
        }
        const out = {}
        for (const [k, v] of Object.entries(val)) out[k] = inlineRefs(v, seen)
        return out
      }
      return val
    }

    const jctx = { toKey }
    const byPred = {}
    for (const [k, v] of Object.entries(doc)) {
      if (k.startsWith('@')) continue
      const key = toKey(k)
      ;(byPred[key] ||= []).push(...this._jsonToObjects(inlineRefs(v), jctx))
    }

    const formData = this._assemble(byPred, config)

    // Fallback: use @id as dct:identifier if field is missing
    if (!formData['dct:identifier'] && doc['@id'] && isURI(doc['@id'])) {
      const field = config?.fields?.['dct:identifier']
      if (!field || !this._isInvalid(doc['@id'], field)) {
        formData['dct:identifier'] = field?.multiple ? [doc['@id']] : doc['@id']
      }
    }

    return formData
  }

  fromRDFXML(text, config) {
    const ns = buildNs(config)
    const xmlDoc = new DOMParser().parseFromString(text, 'application/xml')

    const parseError = xmlDoc.querySelector('parsererror')
    if (parseError) throw new Error(parseError.textContent)

    const rootClass = config?.rootClass || 'dcat:Dataset'
    const rootIri = expandIRI(rootClass, config?.prefixes)
    const split = Math.max(rootIri.lastIndexOf('#'), rootIri.lastIndexOf('/')) + 1
    const rootEl = xmlDoc.getElementsByTagNameNS(rootIri.slice(0, split), rootIri.slice(split))[0]
    if (!rootEl) throw new Error(`Kein ${rootClass} gefunden`)

    const { props } = this._xmlNode(rootEl, ns)
    const byPred = Object.fromEntries(props)

    const about = rootEl.getAttributeNS(RDF_NS, 'about')
    // rdf:about doubles as the identifier; the export also writes it as a
    // dct:identifier literal, so don't import the same value twice.
    if (about && !(byPred['dct:identifier'] || []).some(o => o.value === about)) {
      byPred['dct:identifier'] = [{ kind: 'iri', value: about }, ...(byPred['dct:identifier'] || [])]
    }

    return this._assemble(byPred, config)
  }

  async fromTurtle(text, config) {
    const normalized = this._normalizePrefixes(text)
    const quads = await this._parseTurtle(normalized)
    return this._quadsToFormData(quads, config)
  }

  // ── Preprocessing ──────────────────────────────────────────────────────────

  _normalizePrefixes(text) {
    return text.replace(/^PREFIX\s+(\S+)\s+(<[^>]+>)\s*$/gim, '@prefix $1 $2 .')
  }

  // ── JSON-LD → intermediate model ───────────────────────────────────────────

  _jsonToObjects(v, jctx) {
    if (v == null) return []
    if (Array.isArray(v)) return v.flatMap(x => this._jsonToObjects(x, jctx))
    if (typeof v !== 'object') return [literal(String(v))]

    if ('@value' in v) {
      return v['@value'] == null ? [] : [literal(String(v['@value']), {
        lang: v['@language'] || '',
        datatype: v['@type'] || ''
      })]
    }

    const keys = Object.keys(v)
    const isNode = keys.some(k => k === '@id' || k === '@type' || k.includes(':'))
    if (isNode) {
      if (keys.length === 1 && keys[0] === '@id') return [{ kind: 'iri', value: v['@id'] }]
      return [{ kind: 'bnode', value: v['@id'] || '', resolve: () => this._jsonNode(v, jctx) }]
    }

    // Language map { de: '…', en: '…' } (also { de: ['a', 'b'] })
    return Object.entries(v).flatMap(([lang, x]) =>
      [].concat(x)
        .map(item => (item && typeof item === 'object' && '@value' in item ? item['@value'] : item))
        .filter(item => item != null && item !== '')
        .map(item => literal(String(item), { lang: lang === '@none' ? '' : lang }))
    )
  }

  _jsonNode(v, jctx) {
    const props = new Map()
    let type
    for (const [k, x] of Object.entries(v)) {
      if (k === '@type' || k === 'rdf:type' || k === RDF_TYPE) {
        // Preserve rdf:type for round-trip export
        const t = Array.isArray(x) ? x[0] : x
        if (t && !type) type = jctx.toKey(String(t))
        continue
      }
      if (k.startsWith('@')) continue
      pushProp(props, jctx.toKey(k), this._jsonToObjects(x, jctx))
    }
    return { type, props }
  }

  // ── RDF/XML → intermediate model ───────────────────────────────────────────

  _xmlNode(el, ns) {
    const props = new Map()
    let type
    for (const child of el.children) {
      const pred = this._toPrefixed(child.namespaceURI + child.localName, ns)
      const obj = this._xmlProperty(child, ns)
      if (pred === 'rdf:type' && obj?.kind === 'iri') {
        type ||= this._toPrefixed(obj.value, ns)
        continue
      }
      if (obj) pushProp(props, pred, [obj])
    }
    return { type, props }
  }

  _xmlProperty(propEl, ns) {
    const resource = propEl.getAttributeNS(RDF_NS, 'resource')
    if (resource) return { kind: 'iri', value: resource }

    if (propEl.getAttributeNS(RDF_NS, 'parseType') === 'Resource') {
      return { kind: 'bnode', value: '', resolve: () => this._xmlNode(propEl, ns) }
    }

    const inner = [...propEl.children].find(c => c.namespaceURI === RDF_NS && c.localName === 'Description')
      || propEl.children[0]
    if (inner) {
      const about = inner.getAttributeNS(RDF_NS, 'about')
      const isDescription = inner.namespaceURI === RDF_NS && inner.localName === 'Description'
      return {
        kind: about ? 'iri' : 'bnode',
        value: about,
        resolve: () => {
          const node = this._xmlNode(inner, ns)
          // A typed node element (<dct:PeriodOfTime>) encodes rdf:type in its tag name
          if (!isDescription) node.type = this._toPrefixed(inner.namespaceURI + inner.localName, ns)
          return node
        }
      }
    }

    return literal(propEl.textContent, {
      lang: propEl.getAttributeNS(XML_NS, 'lang') || propEl.getAttribute('xml:lang') || '',
      datatype: propEl.getAttributeNS(RDF_NS, 'datatype') || ''
    })
  }

  // ── Turtle → intermediate model ────────────────────────────────────────────

  async _parseTurtle(text) {
    return new Promise((resolve, reject) => {
      const parser = new Parser()
      const quads = []
      parser.parse(text, (err, quad) => {
        if (err) return reject(err)
        if (quad) quads.push(quad)
        else resolve(quads)
      })
    })
  }

  _quadsToFormData(quads, config) {
    const ns = buildNs(config)
    const bySubject = new Map()
    for (const q of quads) {
      const s = q.subject.value
      if (!bySubject.has(s)) bySubject.set(s, [])
      bySubject.get(s).push(q)
    }

    // Find the main subject whose rdf:type matches the configured root class
    const ROOT_TYPE = expandIRI(config?.rootClass || 'dcat:Dataset', config?.prefixes)
    let mainSubject = null
    for (const [subj, qs] of bySubject) {
      if (qs.some(q => q.predicate.value === RDF_TYPE && q.object.value === ROOT_TYPE)) {
        mainSubject = subj
        break
      }
    }
    if (!mainSubject) mainSubject = [...bySubject.keys()][0]

    const { props } = this._turtleNode(mainSubject, bySubject, ns, new Set([mainSubject]))
    const formData = this._assemble(Object.fromEntries(props), config)

    // Fallback: if dct:identifier was discarded (non-URI literal) but the dataset
    // subject itself is a URI, use that as the identifier
    if (!formData['dct:identifier'] && mainSubject && isURI(mainSubject)) {
      const field = config?.fields?.['dct:identifier']
      if (!field || !this._isInvalid(mainSubject, field)) {
        formData['dct:identifier'] = mainSubject
      }
    }

    return formData
  }

  // `path` holds the subjects currently being resolved, so a cyclic reference
  // terminates instead of recursing forever.
  _turtleNode(subject, bySubject, ns, path) {
    const props = new Map()
    let type
    for (const q of bySubject.get(subject) || []) {
      if (q.predicate.value === RDF_TYPE) {
        type ||= this._toPrefixed(q.object.value, ns)
        continue
      }
      pushProp(props, this._toPrefixed(q.predicate.value, ns), [this._turtleObject(q.object, bySubject, ns, path)])
    }
    return { type, props }
  }

  _turtleObject(o, bySubject, ns, path) {
    if (o.termType === 'Literal') {
      return literal(o.value, { lang: o.language || '', datatype: o.datatype?.value || '' })
    }
    const out = { kind: o.termType === 'BlankNode' ? 'bnode' : 'iri', value: o.value }
    if (bySubject.has(o.value) && !path.has(o.value)) {
      out.resolve = () => this._turtleNode(o.value, bySubject, ns, new Set(path).add(o.value))
    }
    return out
  }

  // ── Intermediate model → form data (shared by all formats) ────────────────

  _assemble(byPred, config) {
    const formData = {}
    for (const [fieldId, field] of Object.entries(config?.fields || {})) {
      const objs = byPred[fieldId]
      if (!objs?.length) continue
      const val = this._finalize(this._toFormValue(objs, field), field)
      if (val !== undefined) formData[fieldId] = val
    }
    return formData
  }

  // coerce → encode → validate; undefined means "discard this value"
  _finalize(val, field) {
    const coerced = this._encodeIfTransformed(this._coerceToFieldType(val, field), field)
    return coerced != null && !this._isInvalid(coerced, field) ? coerced : undefined
  }

  // Recursive: objects / distribution items call back into this for each of
  // their own subFields, at any depth.
  _toFormValue(objs, field) {
    const { type, multiple } = field

    if (type === 'langstring') {
      const literals = objs.filter(o => o.kind === 'literal' && o.value)
      if (multiple) return literals.map(o => ({ value: o.value, lang: o.lang || 'de' }))
      const result = {}
      for (const o of literals) result[o.lang || 'de'] = o.value
      return result
    }

    if (type === 'multiselect') {
      return objs.filter(o => o.kind !== 'bnode' || o.value).map(o => o.value)
    }

    if (type === 'distribution-editor') {
      const subFields = field.subFields?.length ? field.subFields : DEFAULT_DISTRIBUTION_SUBFIELDS
      const keyed = subFields.some(sf => sf.id === 'dcat:accessURL' || sf.id === 'dcat:downloadURL')
      const items = []
      for (const o of objs) {
        const node = o.resolve?.()
        if (!node) continue
        const item = this._nodeToObject(node, subFields)
        if (!item['rdf:type']) item['rdf:type'] = 'dcat:Distribution'
        const keep = keyed
          ? item['dcat:accessURL'] || item['dcat:downloadURL']
          : Object.keys(item).some(k => k !== 'rdf:type')
        if (keep) items.push(item)
      }
      return items
    }

    if (type === 'object') {
      const node = objs.find(o => o.resolve)?.resolve()
      return node ? this._nodeToObject(node, field.subFields || []) : {}
    }

    // text, textarea, uri, date, select, number — skip nodes
    const values = objs
      .filter(o => o.kind === 'literal' || o.kind === 'iri')
      .map(o => this._scalarValue(o.value, field))
      .filter(v => v !== '')
    if (multiple) return values.length ? values : ['']
    return values[0] ?? ''
  }

  _nodeToObject(node, subFields) {
    const result = {}
    if (node.type) result['rdf:type'] = node.type
    const byId = new Map(subFields.map(sf => [sf.id, sf]))
    for (const [pred, objs] of node.props) {
      let sf = byId.get(pred)
      if (!sf) {
        if (byId.size > 0) continue
        sf = { id: pred, type: 'text' }
      }
      const val = this._finalize(this._toFormValue(objs, sf), sf)
      if (val === undefined || this._isEmptyValue(val)) continue
      const clean = SUBFIELD_CLEAN[pred]
      result[pred] = !clean ? val
        : Array.isArray(val) ? val.map(v => (typeof v === 'string' ? clean(v) : v))
        : typeof val === 'string' ? clean(val) : val
    }
    return result
  }

  _isEmptyValue(v) {
    if (v == null || v === '') return true
    if (Array.isArray(v)) return v.every(x => this._isEmptyValue(x))
    if (typeof v === 'object') return Object.values(v).every(x => this._isEmptyValue(x))
    return false
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  _toPrefixed(uri, ns = Object.entries(PREFIXES)) {
    let best = null
    for (const [prefix, base] of ns) {
      if (base && uri.startsWith(base) && (!best || base.length > best.base.length)) best = { prefix, base }
    }
    return best ? `${best.prefix}:${uri.slice(best.base.length)}` : uri
  }

  _scalarValue(val, field) {
    if (field.type === 'date' && val.length > 10 && val[10] === 'T') {
      return val.slice(0, 10)
    }
    return val
  }

  // Ensure the value matches what the form expects for this field type
  _coerceToFieldType(val, field) {
    const { type, multiple } = field

    if (type === 'langstring') {
      if (multiple) {
        if (!Array.isArray(val)) return [{ value: String(val || ''), lang: 'de' }]
        return val
      }
      if (typeof val !== 'object' || Array.isArray(val)) return { de: String(val || '') }
      return val
    }

    if (type === 'multiselect') {
      if (!Array.isArray(val)) return val ? [String(val)] : []
      return val
    }

    if (type === 'distribution-editor') {
      return Array.isArray(val) ? val : []
    }

    if (type === 'object') {
      if (typeof val !== 'object' || Array.isArray(val)) return {}
      return val
    }

    // number: NumberField emits JS numbers, so imported values match that
    // (0 is kept). An unparseable value is kept as text for validation to flag.
    if (type === 'number') {
      const toNumber = (v) => {
        if (v === '' || v == null) return ''
        const n = Number(v)
        return Number.isFinite(n) ? n : String(v)
      }
      if (multiple) return (Array.isArray(val) ? val : [val]).map(toNumber)
      return toNumber(Array.isArray(val) ? val[0] : val)
    }

    // Scalar types with possible multiple
    if (multiple) {
      if (!Array.isArray(val)) return val ? [String(val)] : ['']
      return val
    }

    return val != null ? String(val) : ''
  }

  // Apply encode transform so the stored form is validated, not the raw display form.
  // uriSuffix.encode is idempotent when the value is already a full URI.
  _encodeIfTransformed(coerced, field) {
    if (!field.transform || coerced == null) return coerced
    if (field.multiple && Array.isArray(coerced)) {
      return coerced.map(v => applyEncode(field.transform, v, field.transformOptions, v))
    }
    return applyEncode(field.transform, coerced, field.transformOptions, coerced)
  }

  // Returns true if the value should be discarded (fails validation)
  _isInvalid(val, field) {
    if (!field.validate) return false
    const validator = fieldValidators[field.validate]
    if (!validator) return false

    // For multiple fields, check at least one entry is valid (don't discard the whole array)
    if (field.multiple && Array.isArray(val)) return false

    // Run validator — if it returns errors, discard the value
    try {
      const errors = validator(val, 'de')
      return errors && errors.length > 0
    } catch {
      return false
    }
  }
}
