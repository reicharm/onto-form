import { isURI, isDate, isWKT } from './rdfTypeUtils.js'
import { expandXsdDatatype } from './numericDatatypes.js'
import { WELL_KNOWN_PREFIXES, CORE_PREFIXES } from './namespaces.js'

// JSON-LD term definitions (value coercion). The prefix definitions are added
// per export, see namespacesFor().
const CONTEXT = {
  'dct:title': { '@container': '@language' },
  'dct:description': { '@container': '@language' },
  'dct:issued': { '@type': 'xsd:date' },
  'dct:modified': { '@type': 'xsd:date' },
  'dcat:accessURL': { '@type': '@id' },
  'dcat:downloadURL': { '@type': '@id' },
  'dct:publisher': { '@type': '@id' },
  'dcat:theme': { '@type': '@id' },
  'dct:spatial': { '@type': '@id' }
}

const GEO_NS = 'http://www.opengis.net/ont/geosparql#'
const GEO_WKT = 'geo:wktLiteral'

// ── Intermediate model ────────────────────────────────────────────────────────
// formData is converted once, recursively, into a format-neutral tree of
//   { kind: 'literal', value, lang?, datatype? }   (datatype is compact: xsd:date, geo:wktLiteral, …)
//   { kind: 'iri', value }
//   { kind: 'bnode', type?, props: [{ pred, objs: [node, …] }] }
// Top-level fields and sub-objects (at any depth) go through the exact same
// code, so arrays, language maps, nested objects, numeric typing and the
// falsy-but-valid value 0 behave identically everywhere. The three
// serializers below are thin views over this tree.

function literal(value, extra = {}) {
  return { kind: 'literal', value: String(value), ...extra }
}

// The resolved field config (formConfig.fields, with nested subFields) tells
// us the exact xsd: datatype a numeric field must be exported with.
function numericDatatype(field) {
  return field?.type === 'number' ? (field.datatype || 'xsd:decimal') : null
}

function subFieldOf(field, key) {
  return field?.subFields?.find(sf => sf.id === key)
}

function buildObjects(key, value, field, ctx = {}) {
  if (value == null || value === '') return []

  if (Array.isArray(value)) {
    return value.flatMap(item => buildObjects(key, item, field, { ...ctx, arrayItem: true }))
  }

  if (typeof value === 'object') {
    // Repeatable langstring item { value, lang }
    if ('value' in value) return value.value ? [literal(value.value, { lang: value.lang })] : []

    // Sub-object → blank node (recursive)
    if (isSubObject(value)) {
      const props = []
      for (const [subKey, subVal] of Object.entries(value)) {
        if (!subKey.includes(':') || subKey === 'rdf:type') continue
        const objs = buildObjects(subKey, subVal, subFieldOf(field, subKey), { nested: true })
        if (objs.length) props.push({ pred: subKey, objs })
      }
      if (!props.length) return []
      const type = value['rdf:type'] || (ctx.arrayItem && !ctx.nested ? 'dcat:Distribution' : undefined)
      return [{ kind: 'bnode', type, props }]
    }

    // Language map { de: '…', en: '…' }
    return Object.entries(value).filter(([, v]) => v).map(([lang, v]) => literal(v, { lang }))
  }

  const text = String(value)
  if (ctx.forceLiteral) return [literal(text)]
  const numeric = numericDatatype(field)
  if (numeric) return [literal(text, { datatype: numeric })]
  if (isURI(value)) return [{ kind: 'iri', value: text }]
  if (isDate(value)) return [literal(text, { datatype: 'xsd:date' })]
  if (isWKT(value)) return [literal(text, { datatype: GEO_WKT })]
  return [literal(text)]
}

// dct:identifier is a repeatable field in some profiles (stored as an array),
// so take its first non-empty value as the dataset's identity.
function identifierOf(formData) {
  const v = formData?.['dct:identifier']
  const first = Array.isArray(v) ? v.find(x => x != null && x !== '') : v
  return first == null || first === '' ? '' : String(first)
}

function buildProps(formData, fields) {
  const props = []
  for (const [key, value] of Object.entries(formData || {})) {
    if (key === '@id') continue
    // dct:identifier doubles as the subject IRI / rdf:about / @id, but DCAT-AP
    // also wants it as its own literal — always a literal, never a resource
    // reference, even when its value looks like a URI.
    const objs = buildObjects(key, value, fields?.[key], { forceLiteral: key === 'dct:identifier' })
    if (objs.length) props.push({ pred: key, objs })
  }
  return props
}

function expandDatatype(compact) {
  return expandXsdDatatype(compact).replace(/^geo:/, GEO_NS)
}

// ── JSON-LD view ──────────────────────────────────────────────────────────────

function jsonValue(key, node) {
  if (node.kind === 'iri') return { '@id': node.value }
  if (node.kind === 'literal') {
    if (node.lang) return { '@value': node.value, '@language': node.lang }
    if (node.datatype) {
      // The static context already coerces this term to the datatype.
      if (CONTEXT[key]?.['@type'] === node.datatype) return node.value
      const type = node.datatype.startsWith('geo:') ? expandDatatype(node.datatype) : node.datatype
      return { '@value': node.value, '@type': type }
    }
    return node.value
  }
  const out = {}
  if (node.type) out['@type'] = node.type
  return Object.assign(out, jsonProps(node.props))
}

function jsonProps(props) {
  const out = {}
  for (const { pred, objs } of props) {
    if (CONTEXT[pred]?.['@container'] === '@language') {
      const map = {}
      for (const o of objs) {
        if (o.kind !== 'literal' || o.datatype) continue
        const lang = o.lang || '@none'
        map[lang] = lang in map ? [].concat(map[lang], o.value) : o.value
      }
      if (Object.keys(map).length) out[pred] = map
      continue
    }
    const values = objs.map(o => jsonValue(pred, o))
    out[pred] = values.length === 1 ? values[0] : values
  }
  return out
}

// ── Turtle view ───────────────────────────────────────────────────────────────

function ttlObject(node, indent) {
  if (node.kind === 'iri') return `<${node.value}>`
  if (node.kind === 'literal') {
    const text = `"${escapeTurtle(node.value)}"`
    if (node.lang) return `${text}@${node.lang}`
    if (node.datatype) return `${text}^^${node.datatype}`
    return text
  }
  const lines = []
  if (node.type) lines.push(`a ${node.type}`)
  for (const { pred, objs } of node.props) {
    lines.push(`${pred} ${objs.map(o => ttlObject(o, indent + 4)).join(', ')}`)
  }
  const pad = ' '.repeat(indent + 4)
  const body = lines.map((l, i) => pad + l + (i < lines.length - 1 ? ' ;' : '')).join('\n')
  return `[\n${body}\n${' '.repeat(indent)}]`
}

// ── RDF/XML view ──────────────────────────────────────────────────────────────

function xmlProperty(pred, node, indent) {
  const pad = ' '.repeat(indent)
  if (node.kind === 'iri') return `${pad}<${pred} rdf:resource="${escapeXML(node.value)}"/>`
  if (node.kind === 'literal') {
    const attr = node.lang ? ` xml:lang="${node.lang}"`
      : node.datatype ? ` rdf:datatype="${expandDatatype(node.datatype)}"` : ''
    return `${pad}<${pred}${attr}>${escapeXML(node.value)}</${pred}>`
  }
  const tag = node.type || 'rdf:Description'
  const inner = node.props
    .flatMap(p => p.objs.map(o => xmlProperty(p.pred, o, indent + 4)))
    .join('\n')
  return `${pad}<${pred}>\n${pad}  <${tag}>\n${inner}\n${pad}  </${tag}>\n${pad}</${pred}>`
}


// ── Namespaces ────────────────────────────────────────────────────────────────
// Every export declares the core namespaces, every prefix the data actually
// uses (looked up in the profile's own @prefix declarations first, then the
// library's well-known table), and all of the profile's own prefixes. A prefix
// that is used but declared nowhere would make the document invalid, so say so.

const prefixOf = (name) => {
  const i = name.indexOf(':')
  return i > 0 && !name.startsWith('//', i + 1) ? name.slice(0, i) : null
}

function collectPrefixes(props, used) {
  for (const { pred, objs } of props) {
    used.add(prefixOf(pred))
    for (const o of objs) {
      if (o.kind === 'literal' && o.datatype) used.add(prefixOf(o.datatype))
      if (o.kind === 'bnode') {
        if (o.type) used.add(prefixOf(o.type))
        collectPrefixes(o.props, used)
      }
    }
  }
  return used
}

const warnedPrefixes = new Set()

function namespacesFor(props, rootClass, docPrefixes) {
  const known = { ...WELL_KNOWN_PREFIXES, ...(docPrefixes || {}) }
  const used = collectPrefixes(props, new Set([prefixOf(rootClass)]))
  used.delete(null)
  const ns = {}
  for (const p of CORE_PREFIXES) ns[p] = known[p]
  for (const p of used) if (known[p]) ns[p] = known[p]
  Object.assign(ns, docPrefixes || {})
  const unknown = [...used].filter(p => !known[p] && !warnedPrefixes.has(p))
  if (unknown.length) {
    unknown.forEach(p => warnedPrefixes.add(p))
    console.warn(
      `[RDFExporter] The prefix(es) ${unknown.map(p => `"${p}:"`).join(', ')} are used but not declared by the profile ` +
      'or known to the library, so the exported document will not be valid RDF. Declare them in the SHACL ' +
      "shape's @prefix list."
    )
  }
  return ns
}

// Host apps pass the resolved config straight through —
// exporter.toTurtle(formData, formConfig) — so rootClass, the SHACL document's
// prefixes and the field metadata (numeric datatypes) all come from it. The
// positional form (standard, rootClass, prefixes, fields) stays supported.
function exportOptions(formData, standardOrConfig, rootClass, prefixes, fields) {
  if (standardOrConfig && typeof standardOrConfig === 'object') {
    rootClass = standardOrConfig.rootClass || 'dcat:Dataset'
    prefixes = standardOrConfig.prefixes
    fields = standardOrConfig.fields
  }
  warnIfNoFieldMetadata(formData, fields)
  return { rootClass, prefixes, fields }
}

// Without field metadata a wrong call looks like a normal export (numbers just
// come out untyped), so say so — once, not on every export.
let warnedNoFieldMetadata = false
function warnIfNoFieldMetadata(formData, fields) {
  if (fields !== undefined || warnedNoFieldMetadata || !Object.keys(formData || {}).length) return
  warnedNoFieldMetadata = true
  console.warn(
    '[RDFExporter] No field metadata was passed: numeric values are exported as untyped ' +
    'literals and custom prefixes are not declared. Pass the resolved config, e.g. ' +
    'exporter.toTurtle(formData, formConfig).'
  )
}

export class RDFExporter {
  toJSONLD(formData, standardOrConfig, rootClass = 'dcat:Dataset', prefixes, fields) {
    ;({ rootClass, prefixes, fields } = exportOptions(formData, standardOrConfig, rootClass, prefixes, fields))
    const props = buildProps(formData, fields)
    const doc = {
      '@context': { ...namespacesFor(props, rootClass, prefixes), ...CONTEXT },
      '@type': rootClass,
      '@id': identifierOf(formData) && isURI(identifierOf(formData)) ? identifierOf(formData) : `_:dataset_${Date.now()}`,
      ...jsonProps(props)
    }
    return JSON.stringify(doc, null, 2)
  }

  toRDFXML(formData, standardOrConfig, rootClass = 'dcat:Dataset', prefixes, fields) {
    ;({ rootClass, prefixes, fields } = exportOptions(formData, standardOrConfig, rootClass, prefixes, fields))
    const props = buildProps(formData, fields)
    const nsMap = namespacesFor(props, rootClass, prefixes)
    const nsDecls = Object.entries(nsMap)
      .map(([prefix, ns]) => `  xmlns:${prefix}="${ns}"`)
      .join('\n')

    const id = identifierOf(formData)
    const aboutAttr = id && isURI(id) ? ` rdf:about="${escapeXML(id)}"` : ''

    const lines = props.flatMap(p => p.objs.map(o => xmlProperty(p.pred, o, 4)))

    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<rdf:RDF\n${nsDecls}>`,
      `  <${rootClass}${aboutAttr}>`,
      ...lines,
      `  </${rootClass}>`,
      '</rdf:RDF>',
    ].join('\n')
  }

  toTurtle(formData, standardOrConfig, rootClass = 'dcat:Dataset', docPrefixes, fields) {
    ;({ rootClass, prefixes: docPrefixes, fields } = exportOptions(formData, standardOrConfig, rootClass, docPrefixes, fields))
    const props = buildProps(formData, fields)
    const nsMap = namespacesFor(props, rootClass, docPrefixes)
    const prefixes = [
      ...Object.entries(nsMap).map(([prefix, ns]) => `@prefix ${prefix}: <${ns}> .`),
      ''
    ]

    const id = identifierOf(formData)
    const subject = id && isURI(id) ? `<${id}>` : `_:dataset`

    const lines = props.map(p => `    ${p.pred} ${p.objs.map(o => ttlObject(o, 4)).join(', ')}`)

    if (lines.length === 0) {
      return [...prefixes, `${subject} a ${rootClass} .`].join('\n')
    }

    const body = lines.map((l, i) => i < lines.length - 1 ? l + ' ;' : l + ' .')
    return [...prefixes, `${subject} a ${rootClass} ;`, ...body].join('\n')
  }
}

function escapeXML(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function escapeTurtle(s) {
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r')
}

// Sub-objects have prefixed property keys like "foaf:name", "vcard:fn"
function isSubObject(v) {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false
  return Object.keys(v).some(k => k.includes(':'))
}
