/**
 * Automatic field values, applied by MetadataForm itself — independent of
 * whether a field is rendered. Hidden fields ("visible": false), fields whose
 * visibleIf is currently false and read-only fields are filled exactly like
 * visible ones:
 *
 *   defaultValue  — set once when the field has no value at all (undefined)
 *   compute       — named function from fieldComputes.js, on every change
 *   generate      — named ID generator from idGenerators.js, when empty
 */
import { applyComputes } from './fieldComputes.js'
import { idGenerators } from './idGenerators.js'
import { hasValue } from '../composables/useValidation.js'

const clone = (v) => (v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v)

/**
 * defaultValue + compute. Synchronous; returns the same object when nothing
 * changed, so it can run inside a watcher without looping.
 */
export function applyAutoValues(config, formData, lang) {
  if (!config?.fields) return formData
  const data = formData || {}
  let next = data
  for (const [id, field] of Object.entries(config.fields)) {
    if (field?.defaultValue !== undefined && next[id] === undefined) {
      if (next === data) next = { ...data }
      next[id] = clone(field.defaultValue)
    }
  }
  return applyComputes(config, next, lang)
}

/** Fields with a generator whose value is still empty. */
export function fieldsNeedingId(config, formData) {
  if (!config?.fields) return []
  return Object.values(config.fields)
    .filter(f => f?.generate && !hasValue(formData?.[f.id], f))
}

/**
 * Runs the field's generator. Synchronous generators return the value
 * directly (so it lands before the first render), async ones a Promise.
 */
export function runGenerator(field) {
  const fn = idGenerators[field.generate]
  if (!fn) {
    console.warn(`[idGenerators] Unknown generator: "${field.generate}"`)
    return null
  }
  try {
    return fn(field.generateOptions) ?? null
  } catch (err) {
    console.warn(`[idGenerators] "${field.generate}" failed:`, err)
    return null
  }
}

/** The stored form of a generated value: multiple fields keep an array. */
export function withGeneratedValue(field, current, value) {
  if (!field.multiple) return value
  const items = Array.isArray(current) ? [...current] : []
  const blank = items.findIndex(v => v == null || v === '')
  if (blank >= 0) items[blank] = value
  else items.unshift(value)
  return items
}
