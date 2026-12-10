// Leaflet (and Leaflet-Geoman) read `window` the moment they are imported, so
// importing them at module top level would make the whole library fail to load
// on the server (Nuxt / any SSR host). The map components load them on demand
// from onMounted, which never runs on the server, and only when a map is shown.
// A side benefit: hosts that never render a map don't pay for either library.

let leafletPromise = null
let drawingPromise = null

export function loadLeaflet() {
  leafletPromise ||= import('leaflet')
    .then(({ default: L }) => {
      // Leaflet's default marker icons break under bundlers; point them at the shipped images
      delete L.Icon.Default.prototype._getIconUrl
      L.Icon.Default.mergeOptions({
        iconRetinaUrl: new URL('leaflet/dist/images/marker-icon-2x.png', import.meta.url).href,
        iconUrl:       new URL('leaflet/dist/images/marker-icon.png',   import.meta.url).href,
        shadowUrl:     new URL('leaflet/dist/images/marker-shadow.png', import.meta.url).href,
      })
      return L
    })
    .catch((err) => { leafletPromise = null; throw err })
  return leafletPromise
}

// Geoman patches the Leaflet instance, so it must be loaded after Leaflet
export function loadLeafletWithDrawing() {
  drawingPromise ||= loadLeaflet()
    .then(async (L) => { await import('@geoman-io/leaflet-geoman-free'); return L })
    .catch((err) => { drawingPromise = null; throw err })
  return drawingPromise
}
