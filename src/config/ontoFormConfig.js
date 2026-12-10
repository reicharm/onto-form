import { registerValidator } from './fieldValidators.js'
import { registerCompute } from './fieldComputes.js'
import { registerTransform } from './fieldTransforms.js'
import { registerVisibility } from './fieldVisibility.js'

const _config = {
  assetsBaseUrl: '/'
}

/**
 * Configure global OntoForm settings.
 * Call once before mounting — typically in main.js or the host app's setup.
 *
 * @param {Object} options
 * @param {string} [options.assetsBaseUrl]
 *   Base URL for all static assets fetched by OntoForm (SHACL shapes, UI config
 *   JSON, vocabularies). Defaults to '/'.
 * @param {Object} [options.extend]
 *   Custom functions to register in the OntoForm extension points.
 *   Each key is a map of { name: function } entries.
 * @param {Record<string, Function>}                              [options.extend.validators]
 *   Field validator functions — (value, lang) => string[]
 * @param {Record<string, Function>}                              [options.extend.computes]
 *   Field compute functions — (formData, lang, fieldId) => newValue | undefined
 * @param {Record<string, {display: Function, encode: Function}>} [options.extend.transforms]
 *   Field transform pairs — { display(stored, opts), encode(display, opts, stored) }
 * @param {Record<string, Function>}                              [options.extend.visibility]
 *   visibleIf / requiredIf functions — (formData) => boolean
 */
export function configure(options = {}) {
  if (options.assetsBaseUrl != null) {
    _config.assetsBaseUrl = String(options.assetsBaseUrl).replace(/\/?$/, '/')
  }

  // Registered synchronously: hosts call configure() and then mount straight
  // away, so the functions must exist before the first render (an unknown
  // visibleIf counts as visible, an unknown requiredIf as not required).
  const extend = options.extend
  if (extend) {
    if (extend.validators) registerValidator(extend.validators)
    if (extend.computes) registerCompute(extend.computes)
    if (extend.transforms) registerTransform(extend.transforms)
    if (extend.visibility) registerVisibility(extend.visibility)
  }
}

/**
 * Resolve a relative asset path against the configured base URL.
 * Leading slashes on `path` are stripped so the base URL is always respected.
 * An already-absolute URL (http://, https://, protocol-relative //...) is
 * returned unchanged - e.g. the built-in ui-config vocabulary entries that
 * point at an external authority table instead of a bundled JSON file.
 *
 * @param {string} path - e.g. 'shacl/dcat-ap.ttl'
 * @returns {string}
 */
export function assetUrl(path) {
  const str = String(path)
  if (/^([a-z][a-z0-9+.-]*:)?\/\//i.test(str)) return str
  return _config.assetsBaseUrl + str.replace(/^\//, '')
}
