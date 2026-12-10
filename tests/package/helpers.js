import { execFileSync, execSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const root = path.resolve(__dirname, '../..')
export const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))

export function buildLibrary() {
  execSync('npm run build:lib', { cwd: root, stdio: 'pipe' })
}

// `npm pack` writes the real tarball a registry install would deliver.
// Returns { dir, pkgDir } where pkgDir is <dir>/node_modules/@reicharm/onto-form,
// i.e. exactly where a host project would find it, with vue linked as the peer.
export function installPackedPackage() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ontoform-consumer-'))
  const out = execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', dir], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  const info = JSON.parse(out.slice(out.indexOf('[')))[0]
  const pkgDir = path.join(dir, 'node_modules', ...pkg.name.split('/'))
  fs.mkdirSync(pkgDir, { recursive: true })
  execFileSync('tar', ['-xzf', path.join(dir, info.filename), '-C', pkgDir, '--strip-components=1'])
  fs.symlinkSync(path.join(root, 'node_modules', 'vue'), path.join(dir, 'node_modules', 'vue'), 'dir')
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module' }))
  return { dir, pkgDir, tarball: info }
}

export function runNode(cwd, args, input) {
  return execFileSync(process.execPath, args, { cwd, encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] })
}
