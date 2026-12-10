import { isURI, isDate, isWKT } from './rdfTypeUtils.js'
import { propsForNode } from './ShapeConstraints.js'
import { compactIRI } from './rdfUtils.js'
import { expandXsdDatatype } from './numericDatatypes.js'

const CONTEXT = {
  dct: 'http://purl.org/dc/terms/',
  dcat: 'http://www.w3.org/ns/dcat#',
  foaf: 'http://xmlns.com/foaf/0.1/',
  skos: 'http://www.w3.org/2004/02/skos/core#',
  vcard: 'http://www.w3.org/2006/vcard/ns#',
  xsd: 'http://www.w3.org/2001/XMLSchema#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
  'dct:title': { '@container': '@language' },
  'dct:description': { '@container': '@language' },
  'dct:issued': { '@type': 'xsd:date' },
  'dct:modified': { '@type': 'xsd:date' },
  'dcat:accessURL': { '@type': '@id' },
  'dcat:downloadURL': { '@type': '@id' },
  'dct:publisher': { '@type': '@id' },
  'dcat:theme': { '@type': '@id' },
  'dct:spatial': { '@type': '@id' },
  dcatapatdmp: 'http://dcat-ap.at/dev/dmp/'
}

// Merge the SHACL document's own @prefix declarations (as resolved by
// SHACLParser/BaseConfigResolver, e.g. DZG's dzg:/dcatat:/stat: namespaces)
// on top of a base prefix map. Document prefixes win on a name collision,
// since they reflect what the loaded profile actually declared.
function mergePrefixes(base, docPrefixes) {
  return { ...base, ...(docPrefixes || {}) }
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

// An absolute URI that can be written as <…> in Turtle/RDF-XML - no
// whitespace or characters Turtle forbids inside an IRI.
function isSafeIRI(v) {
  return isURI(v) && !/[\s<>"{}|\\^`]/.test(v)
}

// Turns a value into the IRI a shape requires (sh:nodeKind sh:IRI): an
// absolute IRI as is, an e-mail address as mailto:, a phone number as tel:.
// Anything else stays a literal - it can't be made a valid IRI, and the
// shape's validation will report it.
function asRequiredIRI(text) {
  const v = text.trim()
  if (isSafeIRI(v)) return [{ kind: 'iri', value: v }]
  if (/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(v)) return [{ kind: 'iri', value: `mailto:${v}` }]
  if (/^\+?[\d\s()/.-]{5,}$/.test(v) && /\d{3}/.test(v)) return [{ kind: 'iri', value: `tel:${v.replace(/[\s()/.-]/g, '')}` }]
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
    if (allowed[0] === 'xsd:dateTime' && /^\d{4}-\d{2}-\d{2}$/.test(text)) return { datatype: 'xsd:dateTime', text: `${text}T00:00:00` }
    return { datatype: allowed[0], text }
  }
  const tests = [
    ['xsd:dateTime', () => /^\d{4}-\d{2}-\d{2}T/.test(text)],
    ['xsd:date', () => /^\d{4}-\d{2}-\d{2}$/.test(text)],
    ['xsd:gYearMonth', () => /^\d{4}-\d{2}$/.test(text)],
    ['xsd:gYear', () => /^\d{4}$/.test(text)],
    ['xsd:boolean', () => /^(true|false)$/.test(text)],
    ['xsd:anyURI', () => isSafeIRI(text)],
  ]
  for (const [dt, test] of tests) if (allowed.includes(dt) && test()) return { datatype: dt, text }
  if (/^[+-]?\d+$/.test(text)) {
    const int = allowed.find(d => INTEGER_TYPES.has(d) || DECIMAL_TYPES.has(d))
    if (int) return { datatype: int, text }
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
  const iriOrLiteral = () => isSafeIRI(text) ? [{ kind: 'iri', value: text }] : [literal(text)]
  if (c.nodeKind === 'IRI') return asRequiredIRI(text)
  if (c.nodeKind === 'BlankNode' || c.nodeKind === 'BlankNodeOrIRI') return iriOrLiteral()
  if (c.datatypes.length) {
    const picked = pickDatatype(text, c.datatypes)
    if (!picked || picked.datatype === 'xsd:string') return [literal(text)]
    return [literal(picked.text, { datatype: picked.datatype })]
  }
  // sh:nodeKind sh:Literal without a datatype: a literal, typed by the
  // field config if it has one (a date field still gets xsd:date) - see
  // scalarObject.
  // sh:class without nodeKind/datatype: a resource is expected.
  if (c.classes.length) return iriOrLiteral()
  return null
}

// A plain (non-structured) value: first what the SHACL shape requires for
// this property, then the field type from the form config, and only for
// fields with neither the old value-based inference.
function scalarObject(key, text, field, constraint) {
  const byShape = shapeTyped(text, constraint)
  if (byShape) return byShape
  if (constraint?.nodeKind === 'Literal') {
    const typed = scalarObject(key, text, field, null)
    return typed[0]?.kind === 'literal' ? typed : [literal(text)]
  }

  const iriOrLiteral = () => isSafeIRI(text) ? [{ kind: 'iri', value: text }] : [literal(text)]
  switch (field?.type) {
    case 'text':
    case 'textarea':
    case 'langstring':
      return [literal(text)]
    case 'uri':
    case 'select':
    case 'multiselect':
    case 'searchselect':
      return iriOrLiteral()
    case 'date':
      if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return [literal(text, { datatype: 'xsd:date' })]
      if (/^\d{4}-\d{2}-\d{2}T/.test(text)) return [literal(text, { datatype: 'xsd:dateTime' })]
      return [literal(text)]
    case 'map':
      if (isWKT(text)) return [literal(text, { datatype: GEO_WKT })]
      return iriOrLiteral()
  }

  // No (or an unknown) field type: infer from the value, as before.
  if (isSafeIRI(text)) return [{ kind: 'iri', value: text }]
  if (isDate(text)) return [literal(text, { datatype: 'xsd:date' })]
  if (isWKT(text)) return [literal(text, { datatype: GEO_WKT })]
  return [literal(text)]
}

function subFieldOf(field, key) {
  return field?.subFields?.find(sf => sf.id === key)
}

function compactClass(v) {
  const s = String(v)
  return s.includes('://') ? compactIRI(s) : s
}

// ctx.shape: { constraints, props } - the shapes and the property
// constraints of the node this value belongs to (see ShapeConstraints.js).
function buildObjects(key, value, field, ctx = {}) {
  if (value == null || value === '') return []
  const constraint = ctx.shape?.props?.[key]

  if (Array.isArray(value)) {
    return value.flatMap(item => buildObjects(key, item, field, { ...ctx, arrayItem: true }))
  }

  if (typeof value === 'object') {
    // Repeatable langstring item { value, lang }
    if ('value' in value) return value.value ? [literal(value.value, { lang: value.lang })] : []

    // Sub-object → blank node (recursive)
    if (isSubObject(value)) {
      const type = value['rdf:type'] || (ctx.arrayItem && !ctx.nested ? 'dcat:Distribution' : undefined)
      // The nested node's own shape: by its rdf:type, the property's
      // sh:class, or the property's sh:node.
      const childShape = ctx.shape?.constraints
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
        if (!subKey.includes(':') || subKey === 'rdf:type') continue
        const objs = buildObjects(subKey, subVal, subFieldOf(field, subKey), { nested: true, shape: childShape })
        if (objs.length) props.push({ pred: subKey, objs })
      }
      if (!props.length) return []
      return [{ kind: 'bnode', type, props }]
    }

    // Language map { de: '…', en: '…' }
    return Object.entries(value).filter(([, v]) => v).map(([lang, v]) => literal(v, { lang }))
  }

  const text = String(value)
  if (ctx.forceLiteral) return [literal(text)]
  const numeric = numericDatatype(field)
  if (numeric) return [literal(text, { datatype: numeric })]
  return scalarObject(key, text, field, constraint)
}

// dct:identifier is a repeatable field in some profiles (stored as an array),
// so take its first non-empty value as the dataset's identity.
function identifierOf(formData) {
  const v = formData?.['dct:identifier']
  const first = Array.isArray(v) ? v.find(x => x != null && x !== '') : v
  return first == null || first === '' ? '' : String(first)
}

function buildProps(formData, fields, rootClass, constraints) {
  const shape = constraints
    ? { constraints, props: propsForNode(constraints, { classes: [rootClass] }) }
    : undefined
  const props = []
  for (const [key, value] of Object.entries(formData || {})) {
    if (key === '@id') continue
    // dct:identifier doubles as the subject IRI / rdf:about / @id, but DCAT-AP
    // also wants it as its own literal — always a literal, never a resource
    // reference, even when its value looks like a URI.
    const objs = buildObjects(key, value, fields?.[key], { forceLiteral: key === 'dct:identifier', shape })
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

// Host apps pass the resolved config straight through —
// exporter.toTurtle(formData, formConfig) — so rootClass, the SHACL document's
// prefixes and the field metadata (numeric datatypes) all come from it. The
// positional form (standard, rootClass, prefixes, fields) stays supported.
function exportOptions(standardOrConfig, rootClass, prefixes, fields, constraints) {
  if (standardOrConfig && typeof standardOrConfig === 'object') {
    return {
      rootClass: standardOrConfig.rootClass || 'dcat:Dataset',
      prefixes: standardOrConfig.prefixes,
      fields: standardOrConfig.fields,
      constraints: standardOrConfig.shapeConstraints
    }
  }
  return { rootClass, prefixes, fields, constraints }
}

export class RDFExporter {
  toJSONLD(formData, standardOrConfig, rootClass = 'dcat:Dataset', prefixes, fields, shapeConstraints) {
    let constraints
    ;({ rootClass, prefixes, fields, constraints } = exportOptions(standardOrConfig, rootClass, prefixes, fields, shapeConstraints))
    const context = { ...CONTEXT }
    for (const [prefix, ns] of Object.entries(prefixes || {})) {
      if (ns) context[prefix] = ns
    }
    const doc = {
      '@context': context,
      '@type': rootClass,
      '@id': identifierOf(formData) && isURI(identifierOf(formData)) ? identifierOf(formData) : `_:dataset_${Date.now()}`,
      ...jsonProps(buildProps(formData, fields, rootClass, constraints))
    }
    return JSON.stringify(doc, null, 2)
  }

  toRDFXML(formData, standardOrConfig, rootClass = 'dcat:Dataset', prefixes, fields, shapeConstraints) {
    let constraints
    ;({ rootClass, prefixes, fields, constraints } = exportOptions(standardOrConfig, rootClass, prefixes, fields, shapeConstraints))
    const nsMap = mergePrefixes({
      rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
      dct: 'http://purl.org/dc/terms/',
      dcat: 'http://www.w3.org/ns/dcat#',
      foaf: 'http://xmlns.com/foaf/0.1/',
      skos: 'http://www.w3.org/2004/02/skos/core#',
      vcard: 'http://www.w3.org/2006/vcard/ns#',
      xsd: 'http://www.w3.org/2001/XMLSchema#',
      rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
      dcatapatdmp: 'http://dcat-ap.at/dev/dmp/'
    }, prefixes)
    const nsDecls = Object.entries(nsMap)
      .map(([prefix, ns]) => `  xmlns:${prefix}="${ns}"`)
      .join('\n')

    const id = identifierOf(formData)
    const aboutAttr = id && isURI(id) ? ` rdf:about="${escapeXML(id)}"` : ''

    const lines = buildProps(formData, fields, rootClass, constraints)
      .flatMap(p => p.objs.map(o => xmlProperty(p.pred, o, 4)))

    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<rdf:RDF\n${nsDecls}>`,
      `  <${rootClass}${aboutAttr}>`,
      ...lines,
      `  </${rootClass}>`,
      '</rdf:RDF>',
    ].join('\n')
  }

  toTurtle(formData, standardOrConfig, rootClass = 'dcat:Dataset', docPrefixes, fields, shapeConstraints) {
    let constraints
    ;({ rootClass, prefixes: docPrefixes, fields, constraints } = exportOptions(standardOrConfig, rootClass, docPrefixes, fields, shapeConstraints))
    const nsMap = mergePrefixes({
      dct: 'http://purl.org/dc/terms/',
      dcat: 'http://www.w3.org/ns/dcat#',
      foaf: 'http://xmlns.com/foaf/0.1/',
      xsd: 'http://www.w3.org/2001/XMLSchema#',
      skos: 'http://www.w3.org/2004/02/skos/core#',
      vcard: 'http://www.w3.org/2006/vcard/ns#',
      rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
      geo: GEO_NS,
      locn: 'http://www.w3.org/ns/locn#',
      dcatapatdmp: 'http://dcat-ap.at/dev/dmp/'
    }, docPrefixes)
    const prefixes = [
      ...Object.entries(nsMap).map(([prefix, ns]) => `@prefix ${prefix}: <${ns}> .`),
      ''
    ]

    const id = identifierOf(formData)
    const subject = id && isURI(id) ? `<${id}>` : `_:dataset`

    const lines = buildProps(formData, fields, rootClass, constraints)
      .map(p => `    ${p.pred} ${p.objs.map(o => ttlObject(o, 4)).join(', ')}`)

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
