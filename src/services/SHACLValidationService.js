/**
 * SHACL Validation Service
 *
 * Fetches the SHACL shapes file for the active standard, extracts all
 * property shapes for the dcat:Dataset NodeShape, and validates the current
 * form data against those constraints.
 *
 * Checked constraints
 * ───────────────────
 *   sh:minCount   — required fields
 *   sh:maxCount   — max cardinality
 *   sh:nodeKind   sh:IRI            → value must be a URI
 *                 sh:Literal        → value must NOT be a URI or a structured value
 *                 sh:BlankNodeOrIRI → value must be a URI or a structured value
 *                 sh:BlankNode      → value must be a structured value
 *     A structured (sub-object) value is exported as a blank node - see
 *     RDFExporter - so it is checked as one, not by its inner strings.
 *   sh:datatype   xsd:anyURI → valid URI
 *                 xsd:date   → valid date string
 *   sh:pattern    — JavaScript RegExp test
 *   sh:minLength  — minimum string length
 *   sh:maxLength  — maximum string length
 *
 * Returns
 * ───────
 *   { valid: boolean, violations: Violation[] }
 *
 * Violation shape:
 *   { fieldId, fieldLabel, groupId, severity, constraint, message, shapeRef }
 */

import { parseTTLToStore, compactIRI, isAbsoluteURI, isISODate } from './rdfUtils.js'
import { valuesForPath, primaryFieldId } from '../config/fieldPaths.js'

const SH   = 'http://www.w3.org/ns/shacl#'
const RDF  = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'
const XSD  = 'http://www.w3.org/2001/XMLSchema#'
const DCAT = 'http://www.w3.org/ns/dcat#'

const SEV_VIOLATION = `${SH}Violation`
const SEV_WARNING   = `${SH}Warning`
const SEV_INFO      = `${SH}Info`

export class SHACLValidationService {
  /**
   * @param {string}  ttlContent   Raw Turtle content of the SHACL shapes file
   * @param {object}  formData     Current form data keyed by compact field IRI
   * @param {object}  config       Resolved form config (groups, fields)
   * @returns {{ valid: boolean, violations: object[] }}
   */
  async validate(ttlContent, formData, config) {
    const { store, prefixes } = await parseTTLToStore(ttlContent)
    const shapes = extractNodeShapes(store)

    const datasetShape = Object.values(shapes).find(
      s => s.targetClass === `${DCAT}Dataset`
    )
    if (!datasetShape) return { valid: true, violations: [] }

    const violations = []

    for (const prop of datasetShape.properties) {
      const path    = compactIRI(prop.path, prefixes)
      // All fields writing to this property count together (config/fieldPaths.js).
      const compact = (p) => (p.includes('://') ? compactIRI(p, prefixes) : p)
      const value   = valuesForPath(formData, config?.fields, path, compact)
      const fieldId = primaryFieldId(config?.fields, path, compact)
      const label   = config?.fields?.[fieldId]?.label || { en: fieldId, de: fieldId }
      const groupId = findGroupId(fieldId, config)

      const ctx = { fieldId, fieldLabel: label, groupId, shapeRef: prop.shapeRef }

      // ── sh:minCount ────────────────────────────────────────────────────────
      if (prop.minCount > 0 && countValues(value) < prop.minCount) {
        violations.push(violation(ctx, prop.severity, 'minCount',
          `Pflichtfeld (sh:minCount ${prop.minCount}) — kein Wert angegeben.`,
          `Required field (sh:minCount ${prop.minCount}) — no value provided.`
        ))
        continue // further checks on this field make no sense without a value
      }

      if (countValues(value) === 0) continue // optional, empty — nothing to check

      // ── sh:maxCount ────────────────────────────────────────────────────────
      if (prop.maxCount !== null && countValues(value) > prop.maxCount) {
        violations.push(violation(ctx, prop.severity, 'maxCount',
          `Zu viele Werte (sh:maxCount ${prop.maxCount}, vorhanden: ${countValues(value)}).`,
          `Too many values (sh:maxCount ${prop.maxCount}, found: ${countValues(value)}).`
        ))
      }

      // ── sh:nodeKind ────────────────────────────────────────────────────────
      const allowedKinds = NODE_KINDS[prop.nodeKind]
      if (allowedKinds) {
        const bad = nodeTerms(value).filter(term => !allowedKinds.includes(term.kind))
        if (bad.length) {
          const kindName = prop.nodeKind.slice(SH.length)
          const shown = bad.slice(0, 2).map(term => term.kind === 'bnode' ? '[…]' : term.text).join(', ')
          violations.push(violation(ctx, prop.severity, 'nodeKind',
            `${NODE_KIND_TEXT[kindName]?.de ?? `Ungültige Knotenart (sh:nodeKind sh:${kindName}).`} Ungültig: ${shown}`,
            `${NODE_KIND_TEXT[kindName]?.en ?? `Invalid node kind (sh:nodeKind sh:${kindName}).`} Invalid: ${shown}`
          ))
        }
      }

      // ── sh:datatype ────────────────────────────────────────────────────────
      if (prop.datatype === `${XSD}anyURI`) {
        const bad = stringValues(value).filter(v => !isAbsoluteURI(v))
        if (bad.length) {
          violations.push(violation(ctx, prop.severity, 'datatype',
            `Wert muss eine gültige URI sein (xsd:anyURI).`,
            `Value must be a valid URI (xsd:anyURI).`
          ))
        }
      } else if (prop.datatype === `${XSD}date` || prop.datatype === `${XSD}dateTime`) {
        const bad = stringValues(value).filter(v => !isISODate(v))
        if (bad.length) {
          violations.push(violation(ctx, prop.severity, 'datatype',
            `Wert muss ein gültiges Datum sein (xsd:date). Ungültig: ${bad[0]}`,
            `Value must be a valid date (xsd:date). Invalid: ${bad[0]}`
          ))
        }
      }

      // ── sh:pattern ─────────────────────────────────────────────────────────
      if (prop.pattern) {
        let re
        try { re = new RegExp(prop.pattern) } catch { /* invalid regex in shape */ }
        if (re) {
          const bad = stringValues(value).filter(v => !re.test(v))
          if (bad.length) {
            violations.push(violation(ctx, prop.severity, 'pattern',
              `Wert entspricht nicht dem Muster (sh:pattern ${prop.pattern}).`,
              `Value does not match pattern (sh:pattern ${prop.pattern}).`
            ))
          }
        }
      }

      // ── sh:minLength / sh:maxLength ────────────────────────────────────────
      if (prop.minLength !== null) {
        const bad = stringValues(value).filter(v => v.length < prop.minLength)
        if (bad.length) {
          violations.push(violation(ctx, prop.severity, 'minLength',
            `Wert zu kurz — Minimum ${prop.minLength} Zeichen (sh:minLength).`,
            `Value too short — minimum ${prop.minLength} characters (sh:minLength).`
          ))
        }
      }
      if (prop.maxLength !== null) {
        const bad = stringValues(value).filter(v => v.length > prop.maxLength)
        if (bad.length) {
          violations.push(violation(ctx, prop.severity, 'maxLength',
            `Wert zu lang — Maximum ${prop.maxLength} Zeichen (sh:maxLength).`,
            `Value too long — maximum ${prop.maxLength} characters (sh:maxLength).`
          ))
        }
      }
    }

    const SEV_ORDER = { violation: 0, warning: 1, info: 2 }
    violations.sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity])

    return {
      valid: violations.every(v => v.severity !== 'violation'),
      violations
    }
  }
}

// ── Helpers ────────────────────────────────────────────────────────────────

// Which RDF term kinds each sh:nodeKind accepts.
const NODE_KINDS = {
  [`${SH}IRI`]:                ['iri'],
  [`${SH}Literal`]:            ['literal'],
  [`${SH}BlankNode`]:          ['bnode'],
  [`${SH}BlankNodeOrIRI`]:     ['bnode', 'iri'],
  [`${SH}BlankNodeOrLiteral`]: ['bnode', 'literal'],
  [`${SH}IRIOrLiteral`]:       ['iri', 'literal'],
}

const NODE_KIND_TEXT = {
  IRI:            { de: 'Wert muss eine URI sein (sh:nodeKind sh:IRI).', en: 'Value must be a URI (sh:nodeKind sh:IRI).' },
  Literal:        { de: 'Wert darf keine URI sein (sh:nodeKind sh:Literal).', en: 'Value must not be a URI (sh:nodeKind sh:Literal).' },
  BlankNodeOrIRI: { de: 'Wert muss eine URI oder eine strukturierte Angabe sein (sh:nodeKind sh:BlankNodeOrIRI).', en: 'Value must be a URI or a structured value (sh:nodeKind sh:BlankNodeOrIRI).' },
}

/**
 * The RDF terms a field value is exported as (mirrors RDFExporter's
 * buildObjects): a sub-object (keys like "foaf:name") is a blank node, a
 * { value, lang } item or a language map is a literal, a string is an IRI
 * when it is an absolute URI and a literal otherwise.
 */
function nodeTerms(value) {
  if (value == null || value === '') return []
  if (Array.isArray(value)) return value.flatMap(nodeTerms)
  if (typeof value === 'object') {
    if ('value' in value) return value.value ? [{ kind: 'literal', text: String(value.value) }] : []
    if (isSubObject(value)) return hasSubValue(value) ? [{ kind: 'bnode', text: '' }] : []
    return Object.values(value).filter(v => v).map(v => ({ kind: 'literal', text: String(v) }))
  }
  const text = String(value)
  if (!text.trim()) return []
  return [{ kind: isAbsoluteURI(text) ? 'iri' : 'literal', text }]
}

function isSubObject(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).some(k => k.includes(':'))
}

function hasSubValue(obj) {
  return Object.entries(obj).some(([k, v]) => k !== 'rdf:type' && k.includes(':') && nodeTerms(v).length > 0)
}

function violation(ctx, rawSeverity, constraint, messageDe, messageEn) {
  return {
    fieldId:    ctx.fieldId,
    fieldLabel: ctx.fieldLabel,
    groupId:    ctx.groupId,
    shapeRef:   ctx.shapeRef,
    severity:   normalizeSeverity(rawSeverity),
    constraint,
    messageDe,
    messageEn,
  }
}

function normalizeSeverity(raw) {
  if (raw === SEV_WARNING) return 'warning'
  if (raw === SEV_INFO)    return 'info'
  return 'violation'
}

/** Count non-empty values for cardinality checks. */
function countValues(value) {
  if (value == null || value === '') return 0
  if (Array.isArray(value)) {
    return value.filter(v => {
      if (!v) return false
      if (typeof v === 'object' && 'value' in v) return !!v.value
      if (typeof v === 'object') return Object.values(v).some(x => x)
      return String(v).trim() !== ''
    }).length
  }
  if (typeof value === 'object') {
    return Object.values(value).some(v => v && String(v).trim()) ? 1 : 0
  }
  return String(value).trim() ? 1 : 0
}

/** Extract all string values from a field value for constraint checks. */
function stringValues(value) {
  if (value == null || value === '') return []
  if (Array.isArray(value)) {
    return value.flatMap(v => {
      if (!v) return []
      if (typeof v === 'object' && 'value' in v) return v.value ? [v.value] : []
      if (isSubObject(v)) return []
      if (typeof v === 'object') return Object.values(v).filter(x => typeof x === 'string' && x)
      return [String(v)]
    })
  }
  if (typeof value === 'object') {
    if (isSubObject(value)) return []
    return Object.values(value).filter(v => typeof v === 'string' && v)
  }
  return [String(value)]
}

/** Find the group ID that contains fieldId in the config. */
function findGroupId(fieldId, config) {
  if (!config?.groups) return null
  for (const group of config.groups) {
    if (group.fields?.includes(fieldId)) return group.id
  }
  return null
}

function extractNodeShapes(store) {
  const shapes = {}

  for (const [subject, triples] of store.entries()) {
    const types = triples.filter(t => t.p === `${RDF}type`).map(t => t.o.value)
    if (!types.includes(`${SH}NodeShape`)) continue

    const targetClass  = triples.find(t => t.p === `${SH}targetClass`)?.o.value
    const propNodes    = triples.filter(t => t.p === `${SH}property`).map(t => t.o.value)

    const properties = propNodes
      .map(node => extractPropertyShape(node, store))
      .filter(Boolean)

    shapes[subject] = { subject, targetClass, properties }
  }

  return shapes
}

function extractPropertyShape(node, store) {
  const triples = store.get(node) || []

  const pathTriple = triples.find(t => t.p === `${SH}path`)
  if (!pathTriple) return null

  const lit = (pred) => triples.find(t => t.p === pred)?.o.value ?? null
  const num = (pred) => { const v = lit(pred); return v !== null ? parseInt(v) : null }

  return {
    path:      pathTriple.o.value,
    shapeRef:  node,
    minCount:  num(`${SH}minCount`) ?? 0,
    maxCount:  num(`${SH}maxCount`),
    nodeKind:  lit(`${SH}nodeKind`),
    datatype:  lit(`${SH}datatype`),
    severity:  lit(`${SH}severity`) ?? SEV_VIOLATION,
    pattern:   lit(`${SH}pattern`),
    minLength: num(`${SH}minLength`),
    maxLength: num(`${SH}maxLength`),
  }
}

