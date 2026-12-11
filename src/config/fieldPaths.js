/**
 * One RDF property, several form fields.
 *
 * Normally a field's id *is* its RDF property (dct:title). A field can instead
 * name the property with "path" and use any unique id, so the same property
 * can appear more than once in a form, e.g. dcatap:applicableLegislation as
 * "European" and as "national" legal basis:
 *
 *   "dcatap:applicableLegislation":          { "type": "select", "options": [...EU...] },
 *   "dcatap:applicableLegislation#national": { "path": "dcatap:applicableLegislation", "type": "uri", "multiple": true }
 *
 * Export writes the values of all these fields to the one property. Import
 * hands each value back to the field that claims it: a field claims a value
 * that is one of its options or matches its "valuePattern" (a regular
 * expression); values no field claims go to a field without options and
 * valuePattern (the catch-all), or else to the first field of that property.
 */

/**
 * The RDF property a field writes to. Fields resolved from SHACL carry their
 * sh:path as a full IRI, a UI config usually writes a prefixed name — pass
 * `normalize` (e.g. expand to full IRIs) wherever paths are compared.
 */
export function fieldPath(id, field) {
  return field?.path || id
}

/** Map: property → [field ids], in config order. */
export function fieldIdsByPath(fields, normalize = (p) => p) {
  const byPath = new Map()
  for (const [id, field] of Object.entries(fields || {})) {
    const path = normalize(fieldPath(id, field))
    if (!byPath.has(path)) byPath.set(path, [])
    byPath.get(path).push(id)
  }
  return byPath
}

const patternCache = new Map()
function patternOf(field) {
  const src = field?.valuePattern
  if (!src) return null
  if (!patternCache.has(src)) {
    try { patternCache.set(src, new RegExp(src)) } catch {
      console.warn(`[OntoForm] Invalid valuePattern "${src}" — ignored.`)
      patternCache.set(src, null)
    }
  }
  return patternCache.get(src)
}

/** Whether `field` is the one a value of its property belongs to. */
export function claimsValue(field, value) {
  if (value == null) return false
  const v = String(value)
  if (field?.options?.some(o => String(o?.value ?? o) === v)) return true
  return Boolean(patternOf(field)?.test(v))
}

const isCatchAll = (field) => !field?.valuePattern && !field?.options?.length

/**
 * The id (out of `ids`, all sharing one property) a value goes to on import.
 */
export function targetFieldId(ids, fields, value) {
  if (ids.length === 1) return ids[0]
  return ids.find(id => claimsValue(fields[id], value))
    ?? ids.find(id => isCatchAll(fields[id]))
    ?? ids[0]
}

/**
 * All values the form holds for one property, across every field that writes
 * to it. A single source is returned as is; several are flattened into one
 * array (empty entries dropped).
 */
export function valuesForPath(formData, fields, path, normalize) {
  const ids = fieldIdsByPath(fields, normalize).get(path) || [path]
  const sources = ids.map(id => formData?.[id]).filter(v => v !== undefined)
  if (sources.length <= 1) return sources[0]
  return sources.flatMap(v => (Array.isArray(v) ? v : [v])).filter(v => v != null && v !== '')
}

/** The field a message about `path` should point at (prefer the one with that id). */
export function primaryFieldId(fields, path, normalize) {
  if (fields?.[path]) return path
  return fieldIdsByPath(fields, normalize).get(path)?.[0] ?? path
}
