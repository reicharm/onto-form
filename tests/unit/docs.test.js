import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import * as lib from '../../src/index.js'

// The documentation is what consumers copy from. Its examples must name the
// package the way it is installed, import only what it exports, pass
// configure() options that exist, and its links must lead somewhere.

const root = path.resolve(__dirname, '../..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const docs = ['README.md', ...fs.readdirSync(path.join(root, 'docs')).filter(f => f.endsWith('.md')).map(f => `docs/${f}`)]
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')

function codeBlocks(md) {
  return [...md.matchAll(/```(\w*)\n([\s\S]*?)```/g)].map(m => ({ lang: m[1], code: m[2] }))
}

const jsBlocks = docs.flatMap(f => codeBlocks(read(f)).filter(b => /^(js|ts|vue|javascript|typescript)$/.test(b.lang)).map(b => ({ file: f, ...b })))

describe('code examples', () => {
  const imports = jsBlocks.flatMap(({ file, code }) =>
    [...code.matchAll(/import\s+(?:([\w*\s{},]+?)\s+from\s+)?['"]([^'"]+)['"]/g)].map(m => ({ file, names: m[1], from: m[2] })))

  it('import the library under its real package name', () => {
    const wrong = imports.filter(i => /onto-form/.test(i.from) && i.from !== pkg.name && i.from !== `${pkg.name}/style.css`)
    expect(wrong.map(i => `${i.file}: ${i.from}`)).toEqual([])
  })

  it('never reach into src/ or dist/ of the package (they are not part of its public entry points)', () => {
    expect(imports.filter(i => /\/(src|dist)\//.test(i.from) && i.from.startsWith(pkg.name)).map(i => `${i.file}: ${i.from}`)).toEqual([])
  })

  it('only import names the package exports', () => {
    const missing = []
    for (const i of imports.filter(i => i.from === pkg.name && i.names)) {
      for (const name of i.names.replace(/[{}]/g, '').split(',').map(n => n.trim().split(/\s+as\s+/)[0]).filter(Boolean)) {
        if (!(name in lib)) missing.push(`${i.file}: ${name}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('pass only configure() options that exist', () => {
    const problems = []
    const allowed = new Set(['assetsBaseUrl', 'extend'])
    const allowedExtend = new Set(['validators', 'computes', 'transforms', 'visibility'])
    const topLevelKeys = (body) => {
      const keys = []
      let depth = 0
      for (let i = 0; i < body.length; i++) {
        const c = body[i]
        if (c === '{' || c === '[' || c === '(') depth++
        else if (c === '}' || c === ']' || c === ')') depth--
        else if (depth === 0) {
          const m = /^\s*(\w+)\s*:/.exec(body.slice(i))
          if (m && (i === 0 || /[,{\n]\s*$/.test(body.slice(0, i)))) { keys.push([m[1], i + m[0].length]); i += m[0].length - 1 }
        }
      }
      return keys
    }
    const braceBody = (text, open) => {
      let depth = 0
      for (let i = open; i < text.length; i++) {
        if (text[i] === '{') depth++
        if (text[i] === '}' && --depth === 0) return text.slice(open + 1, i)
      }
      return null
    }
    for (const { file, code } of jsBlocks) {
      for (const m of code.matchAll(/\bconfigure\(\s*\{/g)) {
        const body = braceBody(code, m.index + m[0].length - 1)
        if (body === null) continue
        for (const [key, end] of topLevelKeys(body)) {
          if (!allowed.has(key)) problems.push(`${file}: configure({ ${key} })`)
          if (key === 'extend') {
            const open = body.indexOf('{', end)
            const inner = open >= 0 ? braceBody(body, open) : null
            for (const [k] of inner ? topLevelKeys(inner) : []) if (!allowedExtend.has(k)) problems.push(`${file}: configure({ extend: { ${k} } })`)
          }
        }
      }
    }
    expect(problems).toEqual([])
  })
})

describe('file names', () => {
  it('only mention build outputs that the library build produces', () => {
    const produced = new Set(['onto-form.es.js', 'onto-form.umd.cjs', 'onto-form.css', 'index.html']) // index.html: output of the demo-app build
    const wrong = []
    for (const f of docs) {
      for (const m of read(f).matchAll(/\bdist\/([\w.-]+\.\w+)/g)) if (!produced.has(m[1]) && !m[1].endsWith('.map')) wrong.push(`${f}: dist/${m[1]}`)
    }
    expect(wrong).toEqual([])
  })
})

// GitHub's heading anchors
const slug = (heading) => heading.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-')
function anchors(md) {
  const seen = new Map()
  const out = new Set()
  let fenced = false
  for (const line of md.split('\n')) {
    if (/^```/.test(line)) fenced = !fenced
    const m = !fenced && /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line)
    if (!m) continue
    const text = m[1].replace(/`/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    const base = slug(text)
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    out.add(n ? `${base}-${n}` : base)
  }
  return out
}

describe('links', () => {
  it('lead to a file and a heading that exist', () => {
    const broken = []
    for (const f of docs) {
      const md = read(f).replace(/```[\s\S]*?```/g, '')
      for (const m of md.matchAll(/\]\(([^)\s]*)\)/g)) {
        const [target, hash] = m[1].split('#')
        if (/^(https?:|mailto:)/.test(target)) continue
        const file = target ? path.normalize(path.join(path.dirname(f), target)) : f
        if (!fs.existsSync(path.join(root, file))) { broken.push(`${f}: ${m[1]} (no such file)`); continue }
        if (hash && file.endsWith('.md') && !anchors(read(file)).has(hash)) broken.push(`${f}: ${m[1]} (no such heading)`)
      }
    }
    expect(broken).toEqual([])
  })
})
