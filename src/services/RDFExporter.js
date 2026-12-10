import { isURI, isDate, isWKT } from './rdfTypeUtils.js'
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

// Properties whose value is an e-mail address held as a mailto: IRI in RDF;
// RDFImporter strips the scheme for the form (SUBFIELD_CLEAN), this adds it back.
const MAILTO_PROPS = new Set(['vcard:hasEmail', 'foaf:mbox'])

// Free-text form fields whose RDF value is nonetheless a resource when the
// user enters a full IRI (e.g. an IANA media type URI).
const IRI_TEXT_PROPS = new Set(['dcat:mediaType'])

// A plain (non-structured) value, typed by its field config when there is
// one; heuristics (URI / date / WKT sniffing) only for fields without config.
function scalarObject(key, text, field) {
  const iriOrLiteral = () => isSafeIRI(text) ? [{ kind: 'iri', value: text }] : [literal(text)]

  if (MAILTO_PROPS.has(key)) {
    const addr = text.trim()
    if (!/\s/.test(addr) && addr.includes('@')) {
      return [{ kind: 'iri', value: addr.startsWith('mailto:') ? addr : `mailto:${addr}` }]
    }
    return [literal(text)]
  }

  switch (field?.type) {
    case 'text':
    case 'textarea':
    case 'langstring':
      return IRI_TEXT_PROPS.has(key) ? iriOrLiteral() : [literal(text)]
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
  return scalarObject(key, text, field)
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

// Host apps pass the resolved config straight through —
// exporter.toTurtle(formData, formConfig) — so rootClass, the SHACL document's
// prefixes and the field metadata (numeric datatypes) all come from it. The
// positional form (standard, rootClass, prefixes, fields) stays supported.
function exportOptions(standardOrConfig, rootClass, prefixes, fields) {
  if (standardOrConfig && typeof standardOrConfig === 'object') {
    return {
      rootClass: standardOrConfig.rootClass || 'dcat:Dataset',
      prefixes: standardOrConfig.prefixes,
      fields: standardOrConfig.fields
    }
  }
  return { rootClass, prefixes, fields }
}

export class RDFExporter {
  toJSONLD(formData, standardOrConfig, rootClass = 'dcat:Dataset', prefixes, fields) {
    ;({ rootClass, prefixes, fields } = exportOptions(standardOrConfig, rootClass, prefixes, fields))
    const context = { ...CONTEXT }
    for (const [prefix, ns] of Object.entries(prefixes || {})) {
      if (ns) context[prefix] = ns
    }
    const doc = {
      '@context': context,
      '@type': rootClass,
      '@id': identifierOf(formData) && isURI(identifierOf(formData)) ? identifierOf(formData) : `_:dataset_${Date.now()}`,
      ...jsonProps(buildProps(formData, fields))
    }
    return JSON.stringify(doc, null, 2)
  }

  toRDFXML(formData, standardOrConfig, rootClass = 'dcat:Dataset', prefixes, fields) {
    ;({ rootClass, prefixes, fields } = exportOptions(standardOrConfig, rootClass, prefixes, fields))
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

    const lines = buildProps(formData, fields)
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

  toTurtle(formData, standardOrConfig, rootClass = 'dcat:Dataset', docPrefixes, fields) {
    ;({ rootClass, prefixes: docPrefixes, fields } = exportOptions(standardOrConfig, rootClass, docPrefixes, fields))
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

    const lines = buildProps(formData, fields)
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
