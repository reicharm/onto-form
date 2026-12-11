import { isURI, isDate, isDateTime, isWKT, encodeIri } from './rdfTypeUtils.js'
import { expandXsdDatatype } from './numericDatatypes.js'
import { WELL_KNOWN_PREFIXES, CORE_PREFIXES } from './namespaces.js'
import { propsForNode } from './ShapeConstraints.js'
import { compactIRI } from './rdfUtils.js'
import { fieldPath } from '../config/fieldPaths.js'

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

// BCP 47 shape. An invalid tag would make the whole document invalid (Turtle
// @lang, XML attribute), so such a literal is written without a language.
const LANG_TAG = /^[A-Za-z]{1,8}(-[A-Za-z0-9]{1,8})*$/

function literal(value, extra = {}) {
  const node = { kind: 'literal', value: String(value), ...extra }
  if (node.lang && !LANG_TAG.test(node.lang)) delete node.lang
  return node
}

// xsd:decimal / xsd:integer lexical form: plain digits, never an exponent
// (String(1e21) is "1e+21"), and NaN / Infinity have none at all.
function numberLexical(value) {
  const n = typeof value === 'number' ? value : Number(String(value).trim())
  if (!Number.isFinite(n)) return null
  if (typeof value === 'string' && /^[+-]?\d+(\.\d+)?$/.test(value.trim())) return value.trim()
  const text = String(n)
  return /e/i.test(text) ? n.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 }) : text
}

// A property name is either a prefixed name (dct:title) or a full IRI, with or
// without angle brackets. Anything else cannot be written in any RDF syntax.
const CURIE = /^[A-Za-z][\w-]*:[A-Za-z0-9_](?:[\w.-]*[\w-])?$/
const LOCAL = /^[A-Za-z0-9_](?:[\w.-]*[\w-])?$/
const ABSOLUTE_IRI = /^[a-z][a-z0-9+.-]*:\/\/[^\s<>"{}|\\^`]+$/i

function normalizePredicate(key, known) {
  let k = String(key).trim()
  if (k.startsWith('<') && k.endsWith('>')) k = k.slice(1, -1)
  if (CURIE.test(k)) return k
  if (!ABSOLUTE_IRI.test(k)) return null
  let best = null
  for (const [prefix, ns] of Object.entries(known || {})) {
    if (k.startsWith(ns) && LOCAL.test(k.slice(ns.length)) && (!best || ns.length > best.ns.length)) best = { prefix, ns }
  }
  return best ? `${best.prefix}:${k.slice(best.ns.length)}` : k
}

const isAbsoluteIri = (name) => ABSOLUTE_IRI.test(name)

// The resolved field config (formConfig.fields, with nested subFields) tells
// us the exact xsd: datatype a numeric field must be exported with.
function numericDatatype(field) {
  return field?.type === 'number' ? (field.datatype || 'xsd:decimal') : null
}

function subFieldOf(field, key) {
  return field?.subFields?.find(sf => sf.id === key)
}

// ── Typing a plain value ──────────────────────────────────────────────────────
// Order: what the SHACL shape requires for this property (so the export
// validates against the same shapes file), then the field type from the form
// config, and only for fields with neither, the value-based heuristics.

const iriNode = (text) => ({ kind: 'iri', value: encodeIri(text) })
const iriOrLiteral = (text) => [isURI(text) ? iriNode(text) : literal(text)]

// sh:nodeKind sh:IRI: an absolute IRI as is, an e-mail address as mailto:, a
// phone number as tel:. Anything else stays a literal - it can't be made a
// valid IRI, and validation will report it.
function asRequiredIRI(text) {
  const v = text.trim()
  if (isURI(v)) return [iriNode(v)]
  if (/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(v)) return [iriNode(`mailto:${v}`)]
  if (/^\+?[\d\s()/.-]{5,}$/.test(v) && /\d{3}/.test(v) && !isDate(v) && !isDateTime(v)) {
    return [iriNode(`tel:${v.replace(/[\s()/.-]/g, '')}`)]
  }
  return [literal(text)]
}

const INTEGER_TYPES = new Set(['xsd:integer', 'xsd:nonNegativeInteger', 'xsd:positiveInteger', 'xsd:int', 'xsd:long', 'xsd:short'])
const DECIMAL_TYPES = new Set(['xsd:decimal', 'xsd:double', 'xsd:float'])

// The datatype (out of the ones a shape allows) whose lexical form the value
// has; with a single allowed datatype, that one.
function pickDatatype(text, datatypes) {
  const allowed = datatypes.filter(d => d !== 'rdf:langString')
  if (!allowed.length) return null
  if (allowed.length === 1) {
    // A plain date where only xsd:dateTime is allowed: midnight of that day.
    if (allowed[0] === 'xsd:dateTime' && isDate(text)) return { datatype: 'xsd:dateTime', text: `${text}T00:00:00` }
    return { datatype: allowed[0], text }
  }
  const tests = [
    ['xsd:dateTime', () => isDateTime(text)],
    ['xsd:date', () => isDate(text)],
    ['xsd:gYearMonth', () => /^\d{4}-(0[1-9]|1[0-2])$/.test(text)],
    ['xsd:gYear', () => /^\d{4}$/.test(text)],
    ['xsd:boolean', () => /^(true|false)$/.test(text)],
    ['xsd:anyURI', () => isURI(text)],
  ]
  for (const [dt, test] of tests) if (allowed.includes(dt) && test()) return { datatype: dt, text }
  if (/^[+-]?\d+$/.test(text)) {
    const num = allowed.find(d => INTEGER_TYPES.has(d) || DECIMAL_TYPES.has(d))
    if (num) return { datatype: num, text }
  }
  if (/^[+-]?\d+(\.\d+)?$/.test(text)) {
    const dec = allowed.find(d => DECIMAL_TYPES.has(d))
    if (dec) return { datatype: dec, text }
  }
  if (allowed.includes('xsd:string')) return { datatype: 'xsd:string', text }
  return { datatype: allowed[0], text }
}

// What the shapes file requires of this property's value, if anything.
function shapeTyped(text, c) {
  if (!c) return null
  if (c.nodeKind === 'IRI') return asRequiredIRI(text)
  if (c.nodeKind === 'BlankNode' || c.nodeKind === 'BlankNodeOrIRI') return iriOrLiteral(text)
  if (c.datatypes.length) {
    const picked = pickDatatype(text, c.datatypes)
    if (!picked || picked.datatype === 'xsd:string') return [literal(text)]
    return [literal(picked.text, { datatype: picked.datatype })]
  }
  // sh:nodeKind sh:Literal without a datatype: handled by scalarObject.
  // sh:class without nodeKind/datatype: a resource is expected.
  if (c.classes.length) return iriOrLiteral(text)
  return null
}

function scalarObject(text, field, constraint) {
  const byShape = shapeTyped(text, constraint)
  if (byShape) return byShape
  if (constraint?.nodeKind === 'Literal') {
    // A literal, typed by the field config if it has one (a date stays xsd:date).
    const typed = scalarObject(text, field, null)
    return typed[0]?.kind === 'literal' ? typed : [literal(text)]
  }

  switch (field?.type) {
    case 'text':
    case 'textarea':
    case 'langstring':
      return [literal(text)]
    case 'uri':
      // A field the config says is a URI is an IRI as soon as it has a scheme.
      return /^[a-z][a-z0-9+.-]*:\S/i.test(text) ? [iriNode(text)] : [literal(text)]
    case 'select':
    case 'multiselect':
    case 'searchselect':
      return iriOrLiteral(text)
    case 'date':
      if (isDate(text)) return [literal(text, { datatype: 'xsd:date' })]
      if (isDateTime(text)) return [literal(text, { datatype: 'xsd:dateTime' })]
      return [literal(text)]
    case 'map':
      if (isWKT(text)) return [literal(text, { datatype: GEO_WKT })]
      return iriOrLiteral(text)
  }

  // No (or an unknown) field type: infer from the value.
  if (isURI(text)) return [iriNode(text)]
  if (isDate(text)) return [literal(text, { datatype: 'xsd:date' })]
  if (isDateTime(text)) return [literal(text, { datatype: 'xsd:dateTime' })]
  if (isWKT(text)) return [literal(text, { datatype: GEO_WKT })]
  return [literal(text)]
}

const compactClass = (v) => {
  const s = String(v)
  return s.includes('://') ? compactIRI(s) : s
}

// ctx.shape: { constraints, props } - the shapes and the property constraints
// of the node this value belongs to (see ShapeConstraints.js).
function buildObjects(key, value, field, ctx = {}) {
  if (value == null || value === '') return []
  const constraint = ctx.shape?.props?.[key]

  if (Array.isArray(value)) {
    if (ctx.seen?.has(value)) return []
    ctx.seen?.add(value)
    const items = value.flatMap(item => buildObjects(key, item, field, { ...ctx, arrayItem: true }))
    ctx.seen?.delete(value)
    return items
  }

  if (typeof value === 'object') {
    // Repeatable langstring item { value, lang }
    if ('value' in value) return value.value ? [literal(value.value, { lang: value.lang })] : []

    // Sub-object → blank node (recursive)
    if (isSubObject(value)) {
      if (ctx.seen?.has(value)) return [] // circular reference
      ctx.seen?.add(value)
      const type = value['rdf:type'] || (ctx.arrayItem && !ctx.nested ? 'dcat:Distribution' : undefined)
      // The nested node's own shape: by its rdf:type, the property's
      // sh:class, or the property's sh:node.
      const shape = ctx.shape?.constraints
        ? {
            constraints: ctx.shape.constraints,
            props: propsForNode(ctx.shape.constraints, {
              classes: [...(type ? [compactClass(type)] : []), ...(constraint?.classes || [])],
              shapeIds: constraint?.nodes || [],
            }),
          }
        : undefined
      const props = []
      for (const [subKey, subVal] of Object.entries(value)) {
        if (subKey === 'rdf:type') continue
        const pred = normalizePredicate(subKey, ctx.known)
        if (!pred) continue
        const objs = buildObjects(pred, subVal, subFieldOf(field, subKey), { nested: true, seen: ctx.seen, known: ctx.known, shape })
        if (objs.length) props.push({ pred, objs })
      }
      ctx.seen?.delete(value)
      if (!props.length) return []
      return [{ kind: 'bnode', type, props }]
    }

    // Language map { de: '…', en: '…' }
    return Object.entries(value).filter(([, v]) => v).map(([lang, v]) => literal(v, { lang }))
  }

  const text = String(value)
  if (ctx.forceLiteral) return [literal(text)]
  const numeric = numericDatatype(field)
  if (numeric) {
    const lexical = numberLexical(value)
    return lexical === null ? [] : [literal(lexical, { datatype: numeric })]
  }
  return scalarObject(text, field, constraint)
}

// dct:identifier is a repeatable field in some profiles (stored as an array),
// so take its first non-empty value as the dataset's identity.
function identifierOf(formData) {
  const v = formData?.['dct:identifier']
  const first = Array.isArray(v) ? v.find(x => x != null && x !== '') : v
  return first == null || first === '' ? '' : String(first)
}

function buildProps(formData, fields, known, rootClass, constraints) {
  const shape = constraints
    ? { constraints, props: propsForNode(constraints, { classes: [compactClass(rootClass)] }) }
    : undefined
  const props = []
  const byPred = new Map()
  const seen = new Set()
  for (const [rawKey, value] of Object.entries(formData || {})) {
    if (rawKey === '@id') continue
    const field = fields?.[rawKey]
    // Several fields can write to one property ("path", see config/fieldPaths.js).
    const key = normalizePredicate(fieldPath(rawKey, field), known)
    if (!key) continue
    // dct:identifier doubles as the subject IRI / rdf:about / @id, but DCAT-AP
    // also wants it as its own literal — always a literal, never a resource
    // reference, even when its value looks like a URI.
    const objs = buildObjects(key, value, field ?? fields?.[key], { forceLiteral: key === 'dct:identifier', seen, known, shape })
    if (!objs.length) continue
    if (byPred.has(key)) {
      const prev = byPred.get(key)
      for (const o of objs) {
        // the same value entered in two fields is written once
        if (!prev.objs.some(p => p.kind === o.kind && p.kind !== 'bnode' && p.value === o.value && p.lang === o.lang && p.datatype === o.datatype)) prev.objs.push(o)
      }
    } else {
      const entry = { pred: key, objs }
      byPred.set(key, entry)
      props.push(entry)
    }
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

const ttlName = (name) => (isAbsoluteIri(name) ? `<${encodeIri(name)}>` : name)

function ttlObject(node, indent) {
  if (node.kind === 'iri') return `<${node.value}>`
  if (node.kind === 'literal') {
    const text = `"${escapeTurtle(node.value)}"`
    if (node.lang) return `${text}@${node.lang}`
    if (node.datatype) return `${text}^^${node.datatype}`
    return text
  }
  const lines = []
  if (node.type) lines.push(`a ${ttlName(node.type)}`)
  for (const { pred, objs } of node.props) {
    lines.push(`${ttlName(pred)} ${objs.map(o => ttlObject(o, indent + 4)).join(', ')}`)
  }
  const pad = ' '.repeat(indent + 4)
  const body = lines.map((l, i) => pad + l + (i < lines.length - 1 ? ' ;' : '')).join('\n')
  return `[\n${body}\n${' '.repeat(indent)}]`
}

// ── RDF/XML view ──────────────────────────────────────────────────────────────

// Element names must be prefixed names; a property that is a full IRI gets the
// prefix its namespace already has, or a generated one (ns1, ns2, ...).
function makeQname(nsMap) {
  const prefixByNs = new Map(Object.entries(nsMap).map(([prefix, ns]) => [ns, prefix]))
  const added = {}
  let counter = 0
  const qname = (name) => {
    if (!isAbsoluteIri(name)) return name
    const m = /^(.*[#/])([A-Za-z_][\w.-]*)$/.exec(name)
    if (!m) return null
    let prefix = prefixByNs.get(m[1])
    if (!prefix) {
      do prefix = `ns${++counter}`; while (nsMap[prefix])
      prefixByNs.set(m[1], prefix)
      added[prefix] = m[1]
    }
    return `${prefix}:${m[2]}`
  }
  return { qname, added }
}

function xmlProperty(pred, node, indent, qname) {
  const name = qname(pred)
  if (!name) return ''
  const pad = ' '.repeat(indent)
  if (node.kind === 'iri') return `${pad}<${name} rdf:resource="${escapeXML(node.value)}"/>`
  if (node.kind === 'literal') {
    const attr = node.lang ? ` xml:lang="${node.lang}"`
      : node.datatype ? ` rdf:datatype="${expandDatatype(node.datatype)}"` : ''
    return `${pad}<${name}${attr}>${escapeXML(node.value)}</${name}>`
  }
  const tag = (node.type && qname(node.type)) || 'rdf:Description'
  const inner = node.props
    .flatMap(p => p.objs.map(o => xmlProperty(p.pred, o, indent + 4, qname)))
    .filter(Boolean)
    .join('\n')
  return `${pad}<${name}>\n${pad}  <${tag}>\n${inner}\n${pad}  </${tag}>\n${pad}</${name}>`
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

const knownPrefixes = (docPrefixes) => ({ ...WELL_KNOWN_PREFIXES, ...(docPrefixes || {}) })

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
// positional form (standard, rootClass, prefixes, fields, shapeConstraints)
// stays supported. shapeConstraints (from the resolved config) make values
// come out typed the way the profile's SHACL shapes require.
function exportOptions(formData, standardOrConfig, rootClass, prefixes, fields, constraints) {
  if (standardOrConfig && typeof standardOrConfig === 'object') {
    rootClass = standardOrConfig.rootClass || 'dcat:Dataset'
    prefixes = standardOrConfig.prefixes
    fields = standardOrConfig.fields
    constraints = standardOrConfig.shapeConstraints
  }
  warnIfNoFieldMetadata(formData, fields)
  return { rootClass, prefixes, fields, constraints: constraints || undefined }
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
  toJSONLD(formData, standardOrConfig, rootClass = 'dcat:Dataset', prefixes, fields, shapeConstraints) {
    let constraints
    ;({ rootClass, prefixes, fields, constraints } = exportOptions(formData, standardOrConfig, rootClass, prefixes, fields, shapeConstraints))
    const props = buildProps(formData, fields, knownPrefixes(prefixes), rootClass, constraints)
    const id = identifierOf(formData)
    const doc = {
      '@context': { ...namespacesFor(props, rootClass, prefixes), ...CONTEXT },
      '@type': rootClass,
      '@id': id && isURI(id) ? encodeIri(id) : `_:dataset_${Date.now()}`,
      ...jsonProps(props)
    }
    return JSON.stringify(doc, null, 2)
  }

  toRDFXML(formData, standardOrConfig, rootClass = 'dcat:Dataset', prefixes, fields, shapeConstraints) {
    let constraints
    ;({ rootClass, prefixes, fields, constraints } = exportOptions(formData, standardOrConfig, rootClass, prefixes, fields, shapeConstraints))
    const props = buildProps(formData, fields, knownPrefixes(prefixes), rootClass, constraints)
    const nsMap = namespacesFor(props, rootClass, prefixes)
    const { qname, added } = makeQname(nsMap)

    const id = identifierOf(formData)
    const aboutAttr = id && isURI(id) ? ` rdf:about="${escapeXML(encodeIri(id))}"` : ''
    const root = qname(rootClass) || 'dcat:Dataset'

    const lines = props.flatMap(p => p.objs.map(o => xmlProperty(p.pred, o, 4, qname))).filter(Boolean)
    const nsDecls = Object.entries({ ...nsMap, ...added })
      .map(([prefix, ns]) => `  xmlns:${prefix}="${ns}"`)
      .join('\n')

    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<rdf:RDF\n${nsDecls}>`,
      `  <${root}${aboutAttr}>`,
      ...lines,
      `  </${root}>`,
      '</rdf:RDF>',
    ].join('\n')
  }

  toTurtle(formData, standardOrConfig, rootClass = 'dcat:Dataset', docPrefixes, fields, shapeConstraints) {
    let constraints
    ;({ rootClass, prefixes: docPrefixes, fields, constraints } = exportOptions(formData, standardOrConfig, rootClass, docPrefixes, fields, shapeConstraints))
    const props = buildProps(formData, fields, knownPrefixes(docPrefixes), rootClass, constraints)
    const nsMap = namespacesFor(props, rootClass, docPrefixes)
    const prefixes = [
      ...Object.entries(nsMap).map(([prefix, ns]) => `@prefix ${prefix}: <${ns}> .`),
      ''
    ]

    const id = identifierOf(formData)
    const subject = id && isURI(id) ? `<${encodeIri(id)}>` : `_:dataset`
    const rootRef = ttlName(rootClass)

    const lines = props.map(p => `    ${ttlName(p.pred)} ${p.objs.map(o => ttlObject(o, 4)).join(', ')}`)

    if (lines.length === 0) {
      return [...prefixes, `${subject} a ${rootRef} .`].join('\n')
    }

    const body = lines.map((l, i) => i < lines.length - 1 ? l + ' ;' : l + ' .')
    return [...prefixes, `${subject} a ${rootRef} ;`, ...body].join('\n')
  }
}

// XML 1.0 cannot represent most control characters at all (not even as
// &#...;), nor U+FFFE/U+FFFF or lone surrogates, so they are dropped.
const INVALID_XML_CHARS = /[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu

function escapeXML(s) {
  return String(s)
    .replace(INVALID_XML_CHARS, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const TURTLE_ESCAPES = { '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r' }

function escapeTurtle(s) {
  return String(s).replace(/[\\"\n\r]|[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffe\uffff]/g,
    c => TURTLE_ESCAPES[c] ?? `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
}

// Sub-objects have prefixed property keys like "foaf:name", "vcard:fn"
function isSubObject(v) {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false
  return Object.keys(v).some(k => k.includes(':'))
}
