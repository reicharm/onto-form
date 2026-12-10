// Shared value-shape sniffing used by both RDFImporter and RDFExporter so
// import/export round-trips agree on what counts as a URI/date/WKT literal.
//
// These are heuristics for values whose field type is not known, so they err
// on the side of "plain text": a title such as "Hinweis: Daten vorläufig" or
// "2024-01-01 Sitzung" must never turn into an IRI or an xsd:date.

// scheme://… (no whitespace or characters that cannot be part of an IRI), or one of
// the schemes that are written without slashes
const ABSOLUTE_URI = /^(?:[a-z][a-z0-9+.-]*:\/\/[^\s<>"{}|\\^`]+|(?:urn|mailto|tel|doi|info|isbn|tag):[^\s<>"{}|\\^`]+)$/i

export function isURI(v) {
  return typeof v === 'string' && ABSOLUTE_URI.test(v)
}

// YYYY-MM-DD that is a real calendar date
export function isDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

// xsd:dateTime lexical form: seconds are mandatory, the time zone is optional
export function isDateTime(v) {
  return typeof v === 'string'
    && /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?(Z|[+-](0\d|1[0-3]):[0-5]\d)?$/.test(v)
    && isDate(v.slice(0, 10))
}

export function isWKT(v) {
  return typeof v === 'string' && /^(POLYGON|POINT|LINESTRING|MULTIPOLYGON|MULTIPOINT|MULTILINESTRING|GEOMETRYCOLLECTION)\s*\(/i.test(v.trim())
}

// Characters that may not appear in an IRI reference (control characters, space, < > " { } | ^ ` \)
// are percent-encoded; everything else, including non-ASCII, is left alone.
export function encodeIri(iri) {
  return String(iri).replace(/[\u0000- <>"{}|^`\\\u007f]/g, c => encodeURIComponent(c))
}
