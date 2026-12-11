/**
 * Named compute functions, referenced via "compute": "<name>" in UI config fields.
 *
 * Signature: (formData, lang) => newValue | undefined
 * Return undefined to leave the field unchanged.
 * Return any other value to overwrite the field.
 *
 * Add new functions here and reference them by name in any UI config field.
 * Different standards can assign different compute functions to the same field.
 */

/**
 * Host apps can add compute functions via registerCompute() or
 * configure({ extend: { computes: { … } } }).
 */

import { applyGenerates } from './idGenerators.js'

export const fieldComputeFns = {

  // Sets the field to today's date whenever a title is present.
  // Always overwrites — suitable for "last modified" fields that should stay current.
  setTodayIfTitle: (data) => {
    const title = data['dct:title']
    const hasTitle = title?.de || title?.en || (typeof title === 'string' && title)
    return hasTitle ? new Date().toISOString().slice(0, 10) : undefined
  },

  // Sets the field to today's date only if it has no value yet.
  // Preserves imported or manually entered values — ideal for hidden auto-filled fields.
  setTodayIfTitleAndEmpty: (data, lang, fieldId) => {
    if (data[fieldId]) return undefined
    const title = data['dct:title']
    const hasTitle = title?.de || title?.en || (typeof title === 'string' && title)
    return hasTitle ? new Date().toISOString().slice(0, 10) : undefined
  },

  // Always sets the field to today's date.
  setToday: () => new Date().toISOString().slice(0, 10),

  // Sets dct:language from the current UI language if the field is empty.
  setLanguageFromUI: (data, lang) => {
    if (data['dct:language']) return undefined
    const map = {
      de: 'http://publications.europa.eu/resource/authority/language/DEU',
      en: 'http://publications.europa.eu/resource/authority/language/ENG',
      fr: 'http://publications.europa.eu/resource/authority/language/FRA'
    }
    return map[lang]
  },

}

function equal(a, b) {
  if (a === b) return true
  if (typeof a !== typeof b || a === null || b === null) return false
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * Run the compute functions declared in the config against current form data,
 * then generate values for all "generate" fields.
 *
 * This is the single "fill the data" entry point. It covers every field in the
 * config — visible or hidden ("visible": false) — because visibility only affects
 * rendering, never the data. Runs compute first (synchronous), then generate
 * (generators may be async), so it returns a Promise.
 *
 * Only updates a field when its value actually differs, and returns the original
 * formData reference when nothing changed — this prevents recursive watchers.
 */
export async function applyComputes(config, formData, lang) {
  return applyGenerates(config, runComputes(config, formData, lang))
}

function runComputes(config, formData, lang) {
  if (!config?.fields) return formData

  let updated = false
  const next = { ...formData }

  for (const [fieldId, field] of Object.entries(config.fields)) {
    if (!field?.compute) continue
    const fn = fieldComputeFns[field.compute]
    if (!fn) {
      console.warn(`[fieldComputes] Unknown compute function: "${field.compute}"`)
      continue
    }
    let result
    try {
      result = fn(next, lang, fieldId)
    } catch (err) {
      // A failing (host-registered) compute must not break the whole form.
      console.warn(`[fieldComputes] "${field.compute}" failed for ${fieldId}:`, err)
      continue
    }
    if (result !== undefined && !equal(result, next[fieldId])) {
      next[fieldId] = result
      updated = true
    }
  }

  return updated ? next : formData
}

/**
 * Register one or more custom compute functions.
 *
 * @param {string|Record<string, Function>} nameOrMap
 * @param {Function} [fn]
 */
export function registerCompute(nameOrMap, fn) {
  const entries = typeof nameOrMap === 'string'
    ? { [nameOrMap]: fn }
    : nameOrMap
  for (const [name, func] of Object.entries(entries)) {
    if (fieldComputeFns[name]) {
      console.warn(`[fieldComputes] "${name}" already exists — skipping. Use a unique name.`)
      continue
    }
    fieldComputeFns[name] = func
  }
}
