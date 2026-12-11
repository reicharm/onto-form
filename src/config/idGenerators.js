/**
 * Named ID generator functions, referenced via "generate": "<name>" in UI config fields.
 *
 * Signature: (opts) => Promise<string> | string
 *   opts  — the field's "generateOptions" object (may be undefined)
 *
 * The returned value is always the *stored* value (full URI if a prefix is configured).
 * Generators should be fast and self-contained. Async generators (e.g. DOI minting)
 * may return a Promise.
 *
 * Add new generators here and reference them by name in any field config:
 *   "generate": "uuid",
 *   "generateOptions": { "prefix": "https://data.gv.at/dataset/" }
 */

export const idGenerators = {

  /**
   * RFC 4122 v4 UUID, optionally prepended with a prefix.
   * Uses crypto.randomUUID() when available, falls back to a manual implementation.
   *
   * generateOptions: { prefix?: string }
   */
  uuid(opts) {
    const id = typeof crypto?.randomUUID === 'function'
      ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
          const r = (Math.random() * 16) | 0
          return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
        })
    return opts?.prefix ? opts.prefix + id : id
  },

  /**
   * Slug based on current date + a short random suffix.
   * Format: YYYY-MM-DD-<4 hex chars>
   *
   * generateOptions: { prefix?: string }
   */
  slugDate(opts) {
    const date = new Date().toISOString().slice(0, 10)
    const suffix = Math.floor(Math.random() * 0xffff).toString(16).padStart(4, '0')
    const id = `${date}-${suffix}`
    return opts?.prefix ? opts.prefix + id : id
  },

  /**
   * Nano-ID style: 21 URL-safe characters (A-Za-z0-9_-).
   * Collision probability comparable to UUID v4.
   *
   * generateOptions: { prefix?: string, length?: number }
   */
  nanoid(opts) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'
    const len = opts?.length ?? 21
    const bytes = new Uint8Array(len)
    crypto.getRandomValues(bytes)
    const id = Array.from(bytes).map(b => alphabet[b % alphabet.length]).join('')
    return opts?.prefix ? opts.prefix + id : id
  },

}

/**
 * Run a named generator and return the generated value.
 * Returns null and warns when the generator name is unknown.
 *
 * @param {string} name
 * @param {object|undefined} opts
 * @returns {Promise<string|null>}
 */
export async function generateId(name, opts) {
  const fn = idGenerators[name]
  if (!fn) {
    console.warn(`[idGenerators] Unknown generator: "${name}"`)
    return null
  }
  return fn(opts) ?? null
}

/**
 * Run the "generate" functions declared in the config against current form data.
 *
 * This runs at the data level, not in the field component, so that hidden
 * fields ("visible": false) get generated values too — their component is
 * never rendered and would otherwise stay empty and be missing from exports.
 *
 * Only fields with an empty value (null, undefined or "") are filled —
 * imported or manually entered values are preserved. Idempotent: calling it
 * again on already-filled data returns the same formData reference.
 *
 * Generators may be async (see above), so this is async as well.
 *
 * @param {object} config - resolved form config with a `fields` map
 * @param {object} formData - current form data
 * @returns {Promise<object>} new object if at least one field was filled,
 *   otherwise the same formData reference
 */
export async function applyGenerates(config, formData) {
  if (!config?.fields) return formData

  let updated = false
  const next = { ...formData }

  for (const [fieldId, field] of Object.entries(config.fields)) {
    if (!field.generate) continue
    const current = next[fieldId]
    if (current !== undefined && current !== null && current !== '') continue
    const value = await generateId(field.generate, field.generateOptions)
    if (value != null && value !== current) {
      next[fieldId] = value
      updated = true
    }
  }

  return updated ? next : formData
}
