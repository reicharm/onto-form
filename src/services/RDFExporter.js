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

// Resolved field metadata (the same `fields` map MetadataForm/App.vue already
// hold, including subFields) lets the exporter tag a numeric value with the
// exact xsd: datatype the SHACL shape declared (e.g. dcat:byteSize as
// xsd:nonNegativeInteger), rather than exporting it as an untyped string
// literal that wouldn't satisfy the shape's sh:datatype constraint.
function numericDatatype(fields, key) {
  const field = fields?.[key]
  return field?.type === 'number' ? (field.datatype || 'xsd:decimal') : null
}

function numericSubFieldDatatype(fields, parentKey, subKey) {
  const subField = fields?.[parentKey]?.subFields?.find(sf => sf.id === subKey)
  return subField?.type === 'number' ? (subField.datatype || 'xsd:decimal') : null
}

export class RDFExporter {
  toJSONLD(formData, standard, rootClass = 'dcat:Dataset', prefixes, fields) {
    const context = { ...CONTEXT }
    for (const [prefix, ns] of Object.entries(prefixes || {})) {
      if (ns) context[prefix] = ns
    }
    const doc = {
      '@context': context,
      '@type': rootClass,
      '@id': formData['dct:identifier'] || `_:dataset_${Date.now()}`
    }

    for (const [key, value] of Object.entries(formData || {})) {
      if (value == null || value === '' || key === '@id') continue

      if (Array.isArray(value)) {
        // Repeatable field: array of { value, lang }, plain strings, or sub-objects
        const items = value.flatMap(item => {
          if (item && typeof item === 'object' && 'value' in item) {
            return item.value ? [{ '@value': item.value, '@language': item.lang }] : []
          }
          if (isSubObject(item)) {
            // Distribution or other sub-object: emit as typed blank node
            const rdfType = item['rdf:type'] || 'dcat:Distribution'
            const node = { '@type': rdfType }
            for (const [subKey, subVal] of Object.entries(item)) {
              if (!subKey.includes(':') || subKey === 'rdf:type') continue
              if (!subVal) continue
              const subDatatype = numericSubFieldDatatype(fields, key, subKey)
              if (subDatatype) node[subKey] = { '@value': String(subVal), '@type': subDatatype }
              else if (isURI(subVal)) node[subKey] = { '@id': subVal }
              else if (isWKT(subVal)) node[subKey] = { '@value': subVal, '@type': 'http://www.opengis.net/ont/geosparql#wktLiteral' }
              else node[subKey] = subVal
            }
            return Object.keys(node).length > 1 ? [node] : []
          }
          return item ? [item] : []
        })
        if (items.length > 0) doc[key] = items.length === 1 ? items[0] : items
      } else if (isSubObject(value)) {
        // Sub-object → blank node
        const node = {}
        if (value['rdf:type']) node['@type'] = value['rdf:type']
        for (const [subKey, subVal] of Object.entries(value)) {
          if (!subKey.includes(':') || subKey === 'rdf:type') continue
          if (!subVal) continue
          const subDatatype = numericSubFieldDatatype(fields, key, subKey)
          if (subDatatype) node[subKey] = { '@value': String(subVal), '@type': subDatatype }
          else if (isURI(subVal)) node[subKey] = { '@id': subVal }
          else if (isWKT(subVal)) node[subKey] = { '@value': subVal, '@type': 'http://www.opengis.net/ont/geosparql#wktLiteral' }
          else node[subKey] = subVal
        }
        if (Object.keys(node).length > 0) doc[key] = node
      } else if (typeof value === 'object') {
        // Language map { de: '...', en: '...' }
        const nonEmpty = Object.fromEntries(Object.entries(value).filter(([, v]) => v))
        if (Object.keys(nonEmpty).length > 0) doc[key] = nonEmpty
      } else {
        const datatype = numericDatatype(fields, key)
        doc[key] = datatype ? { '@value': String(value), '@type': datatype } : value
      }
    }

    return JSON.stringify(doc, null, 2)
  }

  toRDFXML(formData, standard, rootClass = 'dcat:Dataset', prefixes, fields) {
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

    const id = formData['dct:identifier']
    const aboutAttr = id && isURI(id) ? ` rdf:about="${escapeXML(id)}"` : ''

    const lines = []

    for (const [key, value] of Object.entries(formData || {})) {
      if (value == null || value === '') continue

      // dct:identifier doubles as the resource's rdf:about above, but DCAT-AP
      // also expects it as its own literal property — always a literal,
      // never a resource reference, even when its value looks like a URI.
      if (key === 'dct:identifier') {
        lines.push(`    <${key}>${escapeXML(String(value))}</${key}>`)
        continue
      }

      if (Array.isArray(value)) {
        for (const item of value) {
          if (!item) continue
          if (typeof item === 'object' && 'value' in item) {
            // langstring item {value, lang}
            if (item.value) lines.push(`    <${key} xml:lang="${item.lang}">${escapeXML(item.value)}</${key}>`)
          } else if (isSubObject(item)) {
            // distribution or other sub-object in an array → typed blank node
            const rdfType = item['rdf:type'] || 'dcat:Distribution'
            const subLines = []
            for (const [subKey, subVal] of Object.entries(item)) {
              if (!subKey.includes(':') || subKey === 'rdf:type') continue
              if (!subVal) continue
              const subDatatype = numericSubFieldDatatype(fields, key, subKey)
              if (subDatatype) subLines.push(`        <${subKey} rdf:datatype="${expandXsdDatatype(subDatatype)}">${escapeXML(String(subVal))}</${subKey}>`)
              else if (isURI(subVal)) subLines.push(`        <${subKey} rdf:resource="${escapeXML(subVal)}"/>`)
              else if (isDate(subVal)) subLines.push(`        <${subKey} rdf:datatype="http://www.w3.org/2001/XMLSchema#date">${escapeXML(subVal)}</${subKey}>`)
              else if (isWKT(subVal)) subLines.push(`        <${subKey} rdf:datatype="http://www.opengis.net/ont/geosparql#wktLiteral">${escapeXML(String(subVal))}</${subKey}>`)
              else subLines.push(`        <${subKey}>${escapeXML(String(subVal))}</${subKey}>`)
            }
            if (subLines.length > 0) {
              lines.push(`    <${key}>\n      <${rdfType}>\n${subLines.join('\n')}\n      </${rdfType}>\n    </${key}>`)
            }
          } else if (numericDatatype(fields, key)) {
            lines.push(`    <${key} rdf:datatype="${expandXsdDatatype(numericDatatype(fields, key))}">${escapeXML(String(item))}</${key}>`)
          } else if (isURI(item)) {
            lines.push(`    <${key} rdf:resource="${escapeXML(item)}"/>`)
          } else if (item) {
            lines.push(`    <${key}>${escapeXML(String(item))}</${key}>`)
          }
        }
      } else if (isSubObject(value)) {
        const subLines = []
        const rdfType = value['rdf:type']
        const openTag = rdfType
          ? `      <${rdfType}>`
          : '      <rdf:Description>'
        const closeTag = rdfType ? `      </${rdfType}>` : '      </rdf:Description>'
        for (const [subKey, subVal] of Object.entries(value)) {
          if (!subKey.includes(':') || subKey === 'rdf:type') continue
          if (!subVal) continue
          const subDatatype = numericSubFieldDatatype(fields, key, subKey)
          if (subDatatype) subLines.push(`        <${subKey} rdf:datatype="${expandXsdDatatype(subDatatype)}">${escapeXML(String(subVal))}</${subKey}>`)
          else if (isURI(subVal)) subLines.push(`        <${subKey} rdf:resource="${escapeXML(subVal)}"/>`)
          else if (isDate(subVal)) subLines.push(`        <${subKey} rdf:datatype="http://www.w3.org/2001/XMLSchema#date">${escapeXML(subVal)}</${subKey}>`)
          else if (isWKT(subVal)) subLines.push(`        <${subKey} rdf:datatype="http://www.opengis.net/ont/geosparql#wktLiteral">${escapeXML(String(subVal))}</${subKey}>`)
          else subLines.push(`        <${subKey}>${escapeXML(String(subVal))}</${subKey}>`)
        }
        if (subLines.length > 0) {
          lines.push(`    <${key}>\n${openTag}\n${subLines.join('\n')}\n${closeTag}\n    </${key}>`)
        }
      } else if (typeof value === 'object') {
        for (const [lang, v] of Object.entries(value)) {
          if (v) lines.push(`    <${key} xml:lang="${lang}">${escapeXML(v)}</${key}>`)
        }
      } else if (numericDatatype(fields, key)) {
        lines.push(`    <${key} rdf:datatype="${expandXsdDatatype(numericDatatype(fields, key))}">${escapeXML(String(value))}</${key}>`)
      } else if (isURI(value)) {
        lines.push(`    <${key} rdf:resource="${escapeXML(value)}"/>`)
      } else if (isDate(value)) {
        lines.push(`    <${key} rdf:datatype="http://www.w3.org/2001/XMLSchema#date">${escapeXML(value)}</${key}>`)
      } else if (isWKT(value)) {
        lines.push(`    <${key} rdf:datatype="http://www.opengis.net/ont/geosparql#wktLiteral">${escapeXML(String(value))}</${key}>`)
      } else {
        lines.push(`    <${key}>${escapeXML(String(value))}</${key}>`)
      }
    }

    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<rdf:RDF\n${nsDecls}>`,
      `  <${rootClass}${aboutAttr}>`,
      ...lines,
      `  </${rootClass}>`,
      '</rdf:RDF>',
    ].join('\n')
  }

  toTurtle(formData, standard, rootClass = 'dcat:Dataset', docPrefixes, fields) {
    const nsMap = mergePrefixes({
      dct: 'http://purl.org/dc/terms/',
      dcat: 'http://www.w3.org/ns/dcat#',
      foaf: 'http://xmlns.com/foaf/0.1/',
      xsd: 'http://www.w3.org/2001/XMLSchema#',
      skos: 'http://www.w3.org/2004/02/skos/core#',
      vcard: 'http://www.w3.org/2006/vcard/ns#',
      rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
      geo: 'http://www.opengis.net/ont/geosparql#',
      locn: 'http://www.w3.org/ns/locn#',
      dcatapatdmp: 'http://dcat-ap.at/dev/dmp/'
    }, docPrefixes)
    const prefixes = [
      ...Object.entries(nsMap).map(([prefix, ns]) => `@prefix ${prefix}: <${ns}> .`),
      ''
    ]

    const id = formData['dct:identifier']
    const subject = id && isURI(id) ? `<${id}>` : `_:dataset`

    // Build flat list of rendered triple lines (predicate + object)
    const lines = []

    for (const [key, value] of Object.entries(formData || {})) {
      if (value == null || value === '') continue

      // dct:identifier doubles as the subject above, but DCAT-AP also
      // expects it as its own literal property — always a literal, never a
      // resource reference, even when its value looks like a URI.
      if (key === 'dct:identifier') {
        lines.push(`    ${key} "${escapeTurtle(String(value))}"`)
        continue
      }

      if (Array.isArray(value)) {
        // Repeatable: one triple per item
        for (const item of value) {
          if (!item) continue
          if (typeof item === 'object' && 'value' in item) {
            // langstring item {value, lang}
            if (item.value) lines.push(`    ${key} "${escapeTurtle(item.value)}"@${item.lang}`)
          } else if (isSubObject(item)) {
            // distribution or other sub-object in an array → blank node
            const rdfType = item['rdf:type'] || 'dcat:Distribution'
            const subLines = [`        a ${rdfType}`]
            for (const [subKey, subVal] of Object.entries(item)) {
              if (!subKey.includes(':') || subKey === 'rdf:type') continue
              if (!subVal) continue
              const subDatatype = numericSubFieldDatatype(fields, key, subKey)
              if (subDatatype) subLines.push(`        ${subKey} "${escapeTurtle(String(subVal))}"^^${subDatatype}`)
              else if (isURI(subVal)) subLines.push(`        ${subKey} <${subVal}>`)
              else if (isDate(subVal)) subLines.push(`        ${subKey} "${subVal}"^^xsd:date`)
              else if (isWKT(subVal)) subLines.push(`        ${subKey} "${escapeTurtle(String(subVal))}"^^geo:wktLiteral`)
              else subLines.push(`        ${subKey} "${escapeTurtle(String(subVal))}"`)
            }
            if (subLines.length > 1) {
              const inner = subLines.map((l, i) => i < subLines.length - 1 ? l + ' ;' : l).join('\n')
              lines.push(`    ${key} [\n${inner}\n    ]`)
            }
          } else if (numericDatatype(fields, key)) {
            lines.push(`    ${key} "${escapeTurtle(String(item))}"^^${numericDatatype(fields, key)}`)
          } else if (isURI(item)) {
            lines.push(`    ${key} <${item}>`)
          } else if (item) {
            lines.push(`    ${key} "${escapeTurtle(String(item))}"`)
          }
        }
      } else if (isSubObject(value)) {
        // Sub-object → blank node
        const subLines = []
        if (value['rdf:type']) subLines.push(`        a ${value['rdf:type']}`)
        for (const [subKey, subVal] of Object.entries(value)) {
          if (!subKey.includes(':') || subKey === 'rdf:type') continue
          if (!subVal) continue
          const subDatatype = numericSubFieldDatatype(fields, key, subKey)
          if (subDatatype) subLines.push(`        ${subKey} "${escapeTurtle(String(subVal))}"^^${subDatatype}`)
          else if (isURI(subVal)) subLines.push(`        ${subKey} <${subVal}>`)
          else if (isDate(subVal)) subLines.push(`        ${subKey} "${subVal}"^^xsd:date`)
          else if (isWKT(subVal)) subLines.push(`        ${subKey} "${escapeTurtle(String(subVal))}"^^geo:wktLiteral`)
          else subLines.push(`        ${subKey} "${escapeTurtle(String(subVal))}"`)
        }
        if (subLines.length > 0) {
          const inner = subLines.map((l, i) =>
            i < subLines.length - 1 ? l + ' ;' : l
          ).join('\n')
          lines.push(`    ${key} [\n${inner}\n    ]`)
        }
      } else if (typeof value === 'object') {
        // Language map { de: '...', en: '...' }
        const parts = Object.entries(value)
          .filter(([, v]) => v)
          .map(([lang, v]) => `"${escapeTurtle(v)}"@${lang}`)
        if (parts.length > 0) lines.push(`    ${key} ${parts.join(', ')}`)
      } else if (numericDatatype(fields, key)) {
        lines.push(`    ${key} "${escapeTurtle(String(value))}"^^${numericDatatype(fields, key)}`)
      } else if (isURI(value)) {
        lines.push(`    ${key} <${value}>`)
      } else if (isDate(value)) {
        lines.push(`    ${key} "${value}"^^xsd:date`)
      } else if (isWKT(value)) {
        lines.push(`    ${key} "${escapeTurtle(String(value))}"^^geo:wktLiteral`)
      } else {
        lines.push(`    ${key} "${escapeTurtle(String(value))}"`)
      }
    }

    if (lines.length === 0) {
      return [...prefixes, `${subject} a ${rootClass} .`].join('\n')
    }

    const body = lines.map((l, i) =>
      i < lines.length - 1 ? l + ' ;' : l + ' .'
    )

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
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')
}

// Sub-objects have prefixed property keys like "foaf:name", "vcard:fn"
function isSubObject(v) {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false
  return Object.keys(v).some(k => k.includes(':'))
}
