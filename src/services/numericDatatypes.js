/**
 * Shared knowledge about which xsd: datatypes are numeric, and which of
 * those are integer-only / non-negative-only. Used by:
 *   - SHACLParser.js   — to resolve sh:datatype into field.type = 'number'
 *   - NumberField.vue  — to set <input type="number"> min/step
 *   - useValidation.js — to validate "must be a (non-negative) (whole) number"
 *   - RDFExporter.js   — to emit the correctly-typed literal on export
 *
 * Keys are compacted ("xsd:decimal"), matching what compactIRI() produces
 * for the xsd: namespace (always hardcoded, regardless of the loaded
 * SHACL document's own @prefix declarations).
 */

export const NUMERIC_DATATYPES = new Set([
  'xsd:integer', 'xsd:decimal', 'xsd:double', 'xsd:float',
  'xsd:nonNegativeInteger', 'xsd:positiveInteger',
  'xsd:nonPositiveInteger', 'xsd:negativeInteger',
  'xsd:long', 'xsd:int', 'xsd:short', 'xsd:byte',
  'xsd:unsignedLong', 'xsd:unsignedInt', 'xsd:unsignedShort', 'xsd:unsignedByte'
])

const INTEGER_DATATYPES = new Set([
  'xsd:integer', 'xsd:nonNegativeInteger', 'xsd:positiveInteger',
  'xsd:nonPositiveInteger', 'xsd:negativeInteger',
  'xsd:long', 'xsd:int', 'xsd:short', 'xsd:byte',
  'xsd:unsignedLong', 'xsd:unsignedInt', 'xsd:unsignedShort', 'xsd:unsignedByte'
])

const NON_NEGATIVE_DATATYPES = new Set([
  'xsd:nonNegativeInteger', 'xsd:positiveInteger',
  'xsd:unsignedLong', 'xsd:unsignedInt', 'xsd:unsignedShort', 'xsd:unsignedByte'
])

export function isNumericDatatype(compacted) {
  return NUMERIC_DATATYPES.has(compacted)
}

export function isIntegerDatatype(compacted) {
  return INTEGER_DATATYPES.has(compacted)
}

export function isNonNegativeDatatype(compacted) {
  return NON_NEGATIVE_DATATYPES.has(compacted)
}

// Compacted "xsd:xxx" -> full XSD namespace IRI. Safe to do unconditionally
// since field.datatype is always produced via compactIRI() against the
// hardcoded xsd: prefix (present in every document's prefix table).
export function expandXsdDatatype(compacted) {
  return compacted.replace(/^xsd:/, 'http://www.w3.org/2001/XMLSchema#')
}
