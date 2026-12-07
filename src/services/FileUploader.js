/**
 * Generic file upload service for distribution files.
 *
 * Supports two upload strategies:
 *   POST  — multipart/form-data, file in a named form field
 *   PUT   — file body sent directly with the file's Content-Type
 *
 * The upload URL may contain a `{filename}` placeholder that is replaced
 * with the URL-encoded original file name before the request is made.
 *
 * ## Authentication (auth provider hook)
 *
 * OntoForm does not manage credentials. Instead, the embedding application
 * registers an async function that returns additional HTTP headers for each
 * upload. This keeps auth logic entirely outside OntoForm.
 *
 * Register a provider once at application startup:
 *
 *   import { FileUploader } from 'onto-form/src/services/FileUploader.js'
 *
 *   // Bearer token (e.g. from your own auth store)
 *   FileUploader.setAuthProvider(async (config) => ({
 *     Authorization: `Bearer ${myAuthStore.getToken()}`
 *   }))
 *
 *   // API key
 *   FileUploader.setAuthProvider(async (config) => ({
 *     'X-API-Key': myConfig.apiKey
 *   }))
 *
 *   // Per-endpoint logic (config.uploadUrl identifies the target)
 *   FileUploader.setAuthProvider(async (config) => {
 *     if (config.uploadUrl.includes('internal-api')) {
 *       return { Authorization: `Bearer ${internalStore.token}` }
 *     }
 *     return { 'X-API-Key': publicApiKey }
 *   })
 *
 *   // OAuth2 / async token fetch
 *   FileUploader.setAuthProvider(async (config) => {
 *     const token = await oauthClient.getValidToken()   // handles refresh internally
 *     return { Authorization: `Bearer ${token}` }
 *   })
 *
 *   // Remove the provider (back to unauthenticated uploads)
 *   FileUploader.setAuthProvider(null)
 *
 * The provider receives the full fileUpload config object so it can make
 * per-endpoint decisions. Returned headers are merged into every request;
 * auth headers take precedence over static `config.headers`.
 *
 * Config object shape (fileUpload field in UI config):
 * {
 *   uploadUrl:        string   — required unless a custom upload handler is
 *                              registered (see below); API endpoint (may
 *                              contain {filename})
 *   method:          string   — "POST" (default) or "PUT"
 *   formField:       string   — form-data field name for POST (default "file")
 *   responseType:    string   — "text" (default) or "json"
 *   responseUrlField:string   — JSON field path for the URL (default "url")
 *   acceptTypes:     string[] — file extensions (e.g. [".pdf", ".csv"]) the
 *                              drop-zone accepts; unset allows any file.
 *                              Overridable per-upload via context.acceptTypes.
 *   headers:         object   — static additional request headers (optional)
 *   auth: {
 *     type:          string   — informational: "bearer"|"apikey"|"basic"|"oauth2cc"
 *                              OntoForm does not act on this; it is a hint for the
 *                              embedding application about what the API expects.
 *   }
 * }
 *
 * ## Custom upload handler (full request/response override)
 *
 * Some backends (e.g. one that scopes uploads to a catalog/dataset via a
 * dynamic query parameter, or that re-uploads to a different endpoint when
 * replacing a file already stored there) don't fit the single declarative
 * config above. Register a handler to take over the entire request —
 * building the URL, choosing POST/PUT, parsing the response — while still
 * reusing OntoForm's drop-zone UI and the auth-provider hook for headers
 * (the handler receives the same `context` the embedding app passed to
 * MetadataForm, so it can read catalogId/datasetId/mode etc. itself; it is
 * responsible for its own auth headers since it doesn't go through fetch()
 * below at all):
 *
 *   FileUploader.setUploadHandler(async (file, config, context) => {
 *     const existing = context?.existingAccessUrl
 *     const method = existing ? 'PUT' : 'POST'
 *     const url = existing
 *       ? `${myApi}data/${extractFileId(existing)}?catalog=${context.catalogId}`
 *       : `${myApi}data?catalog=${context.catalogId}`
 *     const form = new FormData()
 *     form.append('file', file)
 *     const res = await fetch(url, { method, headers: await myAuthHeaders(), body: form })
 *     const { result } = await res.json()
 *     return `${myApi}${result.location.split('/').slice(1).join('/')}`
 *   })
 *
 *   // Remove the handler (back to the built-in declarative behavior)
 *   FileUploader.setUploadHandler(null)
 */

/** @type {((config: object) => Promise<Record<string,string>>) | null} */
let _authProvider = null

/** @type {((file: File, config: object, context: object | null) => Promise<string>) | null} */
let _uploadHandler = null

export class FileUploader {
  /**
   * Registers a global async function that returns auth headers for every upload.
   * Pass null to remove the provider (uploads will be unauthenticated).
   *
   * @param {((config: object) => Promise<Record<string,string>>) | null} providerFn
   */
  static setAuthProvider(providerFn) {
    _authProvider = providerFn ?? null
  }

  /**
   * Registers a global async function that fully replaces the built-in
   * upload request/response logic (see the "Custom upload handler" section
   * of this file's doc comment). Pass null to restore the default behavior.
   *
   * @param {((file: File, config: object, context: object | null) => Promise<string>) | null} handlerFn
   */
  static setUploadHandler(handlerFn) {
    _uploadHandler = handlerFn ?? null
  }

  /**
   * @param {File} file
   * @param {object} config — fileUpload config block from the field definition
   * @param {object | null} [context] — embedding-app context passed down
   *   from MetadataForm (e.g. { catalogId, datasetId, mode }), plus
   *   `existingAccessUrl` (the distribution's current dcat:accessURL, added
   *   by DistributionForm) — forwarded as-is to a registered upload handler;
   *   ignored by the built-in behavior below.
   * @returns {Promise<string>} download URL returned by the API
   */
  async upload(file, config, context = null) {
    if (_uploadHandler) return _uploadHandler(file, config, context)

    if (!config?.uploadUrl) throw new Error('fileUpload.uploadUrl is not configured')

    const url = config.uploadUrl.replace('{filename}', encodeURIComponent(file.name))
    const method = (config.method || 'POST').toUpperCase()

    // Static config headers < auth provider headers (provider may override)
    const authHeaders = _authProvider ? await _authProvider(config) : {}
    const headers = { ...(config.headers || {}), ...authHeaders }

    let body
    if (method === 'PUT') {
      headers['Content-Type'] = file.type || 'application/octet-stream'
      body = file
    } else {
      const fd = new FormData()
      fd.append(config.formField || 'file', file, file.name)
      body = fd
    }

    const res = await fetch(url, { method, headers, body })

    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`Upload failed: HTTP ${res.status}${text ? ' – ' + text.slice(0, 200) : ''}`)
    }

    const responseType = config.responseType || 'text'

    if (responseType === 'json') {
      const data = await res.json()
      const fieldPath = config.responseUrlField || 'url'
      const downloadUrl = getNestedField(data, fieldPath)
      if (!downloadUrl) throw new Error(`Response JSON has no field "${fieldPath}"`)
      return String(downloadUrl)
    }

    return (await res.text()).trim()
  }
}

function getNestedField(obj, path) {
  return path.split('.').reduce((o, k) => (o != null ? o[k] : undefined), obj)
}
