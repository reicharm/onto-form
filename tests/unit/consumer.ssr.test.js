// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'

// Hosts such as Nuxt import the library on the server, where there is no
// window/document. Importing must not touch them, and rendering must not crash.

describe('server-side usage (no DOM)', () => {
  it('there really is no DOM in this environment', () => {
    expect(typeof window).toBe('undefined')
    expect(typeof document).toBe('undefined')
  })

  it('importing the library entry point does not throw and adds no globals', async () => {
    const before = new Set(Object.getOwnPropertyNames(globalThis))
    const lib = await import('../../src/index.js')
    const added = Object.getOwnPropertyNames(globalThis).filter(k => !before.has(k))
    expect(Object.keys(lib).length).toBeGreaterThan(10)
    expect(added).toEqual([])
  })

  it('renders MetadataForm to a string on the server', async () => {
    const { MetadataForm } = await import('../../src/index.js')
    const config = { standard: 't', groups: [{ id: 'g', label: { de: 'Grunddaten' }, fields: ['dct:title'] }], fields: { 'dct:title': { id: 'dct:title', type: 'text', label: { de: 'Titel' } } } }
    const html = await renderToString(createSSRApp({ render: () => h(MetadataForm, { config, lang: 'de' }) }))
    expect(html).toContain('Titel')
  })

  it('renders MetadataViewer with data to a string on the server', async () => {
    const { MetadataViewer } = await import('../../src/index.js')
    const config = { standard: 't', groups: [{ id: 'g', label: { de: 'Grunddaten' }, fields: ['dct:title'] }], fields: { 'dct:title': { id: 'dct:title', type: 'text', label: { de: 'Titel' } } } }
    const html = await renderToString(createSSRApp({ render: () => h(MetadataViewer, { config, modelValue: { 'dct:title': 'Hallo' }, lang: 'de' }) }))
    expect(html).toContain('Hallo')
  })

  it('the RDF services work without a DOM (JSON-LD and Turtle; RDF/XML needs DOMParser)', async () => {
    const { RDFExporter, RDFImporter } = await import('../../src/index.js')
    const fields = { 'dct:title': { type: 'text' } }
    const ttl = new RDFExporter().toTurtle({ 'dct:title': 'x' }, { fields })
    expect(ttl).toContain('dct:title "x"')
    expect(await new RDFImporter().fromTurtle(ttl, { fields })).toEqual({ 'dct:title': 'x' })
    expect(new RDFImporter().fromJSONLD(new RDFExporter().toJSONLD({ 'dct:title': 'x' }, { fields }), { fields })).toEqual({ 'dct:title': 'x' })
  })
})
