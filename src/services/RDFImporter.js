import { Parser } from 'n3'
import { fieldIdsByPath, targetFieldId } from '../config/fieldPaths.js'
import { fieldValidators } from '../config/fieldValidators.js'
import { expandIRI } from './rdfUtils.js'
import { applyEncode } from '../config/fieldTransforms.js'
import { isURI } from './rdfTypeUtils.js'
import { WELL_KNOWN_PREFIXES } from './namespaces.js'

const PREFIXES = WELL_KNOWN_PREFIXES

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

// Fields are matched by full IRI, never by prefix name: a field id is expanded
// with the profile's own prefixes (config.prefixes, then the built-in table) and
// compared with the IRI found in the document. So it does not matter which
// prefix names the document, the SHACL shape or the UI config happen to use
// for a namespace (a shape that declares `lcon:` for locn still matches
// `locn:geometry`), and ids written as <full IRIs> work too.
//
// Prefixed names are only produced for the *values* the form stores (rdf:type
// of sub-objects); there the conventional names come first.
function makeResolver(config) {
  const ns = [...Object.entries(PREFIXES), ...Object.entries(config?.prefixes || {})]
  return {
    ns,
    expandId(id) {
      const raw = id.startsWith('<') && id.endsWith('>') ? id.slice(1, -1) : id
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) || raw.startsWith('urn:')) return raw
      return expandIRI(raw, config?.prefixes)
    }
  }
}

export class RDFImporter {
  fromJSONLD(text, config) {
    let parsed = JSON.parse(text)
    // A top-level array is a JSON-LD document in expanded form: a list of nodes
    if (Array.isArray(parsed)) parsed = { '@graph': parsed }
    if (parsed === null || typeof parsed !== 'object') {
      throw new Error('Not a JSON-LD document: expected a JSON object (or an array of nodes)')
    }
    const rx = makeResolver(config)
    const ns = rx.ns

    // Unwrap @graph: find the root-class node and build a lookup table for sub-nodes
    let doc = parsed
    let graphIndex = Object.create(null)
    if (Array.isArray(parsed['@graph'])) {
      // ignore entries that are not nodes (null, numbers, strings)
      parsed = { ...parsed, '@graph': parsed['@graph'].filter(n => n && typeof n === 'object' && !Array.isArray(n)) }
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

    // A property key may be a full IRI, a CURIE using one of the document's own
    // @context prefixes, or one of the profile's prefixed names: resolve it to the full IRI
    const toIri = (k) => {
      if (k.startsWith('@')) return k
      const m = /^([^:/]+):(.+)$/.exec(k)
      if (m && ctxPrefixes[m[1]]) return ctxPrefixes[m[1]] + m[2]
      return rx.expandId(k)
    }
    // A type value is stored in prefixed form
    const toType = (t) => this._toPrefixed(toIri(t), ns)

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

    const jctx = { toIri, toType }
    const byPred = new Map()
    for (const [k, v] of Object.entries(doc)) {
      if (k.startsWith('@')) continue
      pushProp(byPred, toIri(k), this._jsonToObjects(inlineRefs(v), jctx))
    }

    const formData = this._assemble(byPred, config, rx)

    // Fallback: use @id as dct:identifier if field is missing
    if (!formData['dct:identifier'] && doc['@id'] && isURI(doc['@id'])) {
      const field = config?.fields?.['dct:identifier']
      if (field && !this._isInvalid(doc['@id'], field)) {
        formData['dct:identifier'] = field.multiple ? [doc['@id']] : doc['@id']
      }
    }

    return formData
  }

  fromRDFXML(text, config) {
    const rx = makeResolver(config)
    const ns = rx.ns
    const xmlDoc = new DOMParser().parseFromString(text, 'application/xml')

    const parseError = xmlDoc.querySelector('parsererror')
    if (parseError) throw new Error(parseError.textContent)

    const rootClass = config?.rootClass || 'dcat:Dataset'
    const rootIri = expandIRI(rootClass, config?.prefixes)
    const split = Math.max(rootIri.lastIndexOf('#'), rootIri.lastIndexOf('/')) + 1
    const rootEl = xmlDoc.getElementsByTagNameNS(rootIri.slice(0, split), rootIri.slice(split))[0]
    if (!rootEl) throw new Error(`Kein ${rootClass} gefunden`)

    const { props: byPred } = this._xmlNode(rootEl, ns)

    const about = rootEl.getAttributeNS(RDF_NS, 'about')
    // rdf:about doubles as the identifier; the export also writes it as a
    // dct:identifier literal, so don't import the same value twice.
    const idIri = rx.expandId('dct:identifier')
    if (about && !(byPred.get(idIri) || []).some(o => o.value === about)) {
      byPred.set(idIri, [{ kind: 'iri', value: about }, ...(byPred.get(idIri) || [])])
    }

    return this._assemble(byPred, config, rx)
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
    // { "@list": [...] } / { "@set": [...] } just wrap a list of values
    if (keys.length === 1 && (keys[0] === '@list' || keys[0] === '@set')) return this._jsonToObjects(v[keys[0]], jctx)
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
        if (t && !type) type = jctx.toType(String(t))
        continue
      }
      if (k.startsWith('@')) continue
      pushProp(props, jctx.toIri(k), this._jsonToObjects(x, jctx))
    }
    return { type, props }
  }

  // ── RDF/XML → intermediate model ───────────────────────────────────────────

  _xmlNode(el, ns) {
    const props = new Map()
    let type
    for (const child of el.children) {
      const pred = child.namespaceURI + child.localName
      const obj = this._xmlProperty(child, ns)
      if (pred === RDF_TYPE && obj?.kind === 'iri') {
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
    const rx = makeResolver(config)
    const ns = rx.ns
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
    const formData = this._assemble(props, config, rx)

    // Fallback: if dct:identifier was discarded (non-URI literal) but the dataset
    // subject itself is a URI, use that as the identifier
    if (!formData['dct:identifier'] && mainSubject && isURI(mainSubject)) {
      const field = config?.fields?.['dct:identifier']
      if (field && !this._isInvalid(mainSubject, field)) {
        formData['dct:identifier'] = field.multiple ? [mainSubject] : mainSubject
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
      pushProp(props, q.predicate.value, [this._turtleObject(q.object, bySubject, ns, path)])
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

  _assemble(byPred, config, rx) {
    const formData = {}
    const fields = config?.fields || {}
    // Several fields can share one property ("path"): each value goes to the
    // field that claims it (see config/fieldPaths.js).
    for (const [iri, ids] of fieldIdsByPath(fields, (p) => rx.expandId(p))) {
      const objs = byPred.get(iri)
      if (!objs?.length) continue
      const parts = new Map(ids.map(id => [id, []]))
      for (const o of objs) parts.get(targetFieldId(ids, fields, o.value)).push(o)
      for (const [fieldId, own] of parts) {
        if (!own.length) continue
        const field = fields[fieldId]
        const val = this._finalize(this._toFormValue(own, field, rx), field)
        if (val !== undefined) formData[fieldId] = val
      }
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
  _toFormValue(objs, field, rx) {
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
        const item = this._nodeToObject(node, subFields, rx)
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
      return node ? this._nodeToObject(node, field.subFields || [], rx) : {}
    }

    // text, textarea, uri, date, select, number — skip nodes
    const values = objs
      .filter(o => o.kind === 'literal' || o.kind === 'iri')
      .map(o => this._scalarValue(o.value, field))
      .filter(v => v !== '')
    if (multiple) return values.length ? values : ['']
    return values[0] ?? ''
  }

  _nodeToObject(node, subFields, rx) {
    const result = {}
    if (node.type) result['rdf:type'] = node.type
    const byIri = new Map(subFields.map(sf => [rx.expandId(sf.id), sf]))
    for (const [pred, objs] of node.props) {
      let sf = byIri.get(pred)
      if (!sf) {
        if (byIri.size > 0) continue
        sf = { id: this._toPrefixed(pred, rx.ns), type: 'text' }
      }
      const val = this._finalize(this._toFormValue(objs, sf, rx), sf)
      if (val === undefined || this._isEmptyValue(val)) continue
      const clean = SUBFIELD_CLEAN[sf.id]
      result[sf.id] = !clean ? val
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
