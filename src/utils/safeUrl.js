// Values shown as links come from RDF documents that may be imported or loaded
// from a third party. A `javascript:` or `data:` URL in an href runs script in
// the host page when clicked (Vue does not sanitize hrefs), so only these
// schemes ever become links. Anything else is shown as plain text.
const SAFE_LINK = /^(https?:\/\/|mailto:)/i

/** The URL if it is safe to use as a link target, otherwise null. */
export function safeHref(value) {
  if (typeof value !== 'string') return null
  const url = value.trim()
  return SAFE_LINK.test(url) ? url : null
}
