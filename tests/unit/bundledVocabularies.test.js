import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const load = (name) => JSON.parse(readFileSync(resolve(__dirname, `../../public/vocabularies/${name}.json`), 'utf-8'))
const codes = (entries) => entries.map((e) => e.value.split('/').pop())

describe('bundled vocabularies', () => {
  it('data-theme lists all 13 EU data themes with German and English labels', () => {
    const themes = load('data-theme')
    expect(codes(themes).sort()).toEqual([
      'AGRI', 'ECON', 'EDUC', 'ENER', 'ENVI', 'GOVE', 'HEAL', 'INTR', 'JUST', 'REGI', 'SOCI', 'TECH', 'TRAN',
    ])
    for (const t of themes) {
      expect(t.value).toMatch(/^http:\/\/publications\.europa\.eu\/resource\/authority\/data-theme\/[A-Z]{4}$/)
      expect(t.label.de).toBeTruthy()
      expect(t.label.en).toBeTruthy()
    }
  })

  it('file-format uses EU file-type URIs, has no duplicates and includes the commonly used formats', () => {
    const formats = load('file-format')
    for (const f of formats) {
      expect(f.value).toMatch(/^http:\/\/publications\.europa\.eu\/resource\/authority\/file-type\/[A-Z0-9_]+$/)
      expect(f.label.de).toBeTruthy()
      expect(f.label.en).toBeTruthy()
    }
    expect(new Set(codes(formats)).size).toBe(formats.length)
    for (const code of ['CSV', 'PDF', 'JSON', 'HTML', 'ZIP', 'SHP', 'WMS_SRVC', 'WFS_SRVC', 'KML', 'XML', 'XLSX', 'GEOJSON', 'OP_DATPRO']) {
      expect(codes(formats)).toContain(code)
    }
  })
})
