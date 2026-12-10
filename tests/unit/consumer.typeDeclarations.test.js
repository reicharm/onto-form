import { describe, it, expect } from 'vitest'
import path from 'node:path'
import ts from 'typescript'
import * as lib from '../../src/index.js'

// The package ships src/index.d.ts as its types. Compile a realistic consumer
// (tests/consumer/consumer.fixture.ts) against it with the real TypeScript
// compiler, so a stale or wrong declaration fails here instead of in a host app.

const root = path.resolve(__dirname, '../..')

function diagnostics() {
  const configPath = path.join(root, 'tests/consumer/tsconfig.json')
  const cfg = ts.getParsedCommandLineOfConfigFile(configPath, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (d) => { throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n')) }
  })
  const program = ts.createProgram({ rootNames: cfg.fileNames, options: cfg.options })
  return ts.getPreEmitDiagnostics(program).map(d => {
    const where = d.file ? `${path.relative(root, d.file.fileName)}:${d.file.getLineAndCharacterOfPosition(d.start).line + 1}` : ''
    return `${where} TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`
  })
}

describe('src/index.d.ts', () => {
  it('compiles the documented consumer usage with strict TypeScript (and rejects misuse)', () => {
    expect(diagnostics()).toEqual([])
  }, 60000)

  describe('stays in sync with the runtime', () => {
    const dts = path.join(root, 'src/index.d.ts')
    const program = ts.createProgram({
      rootNames: [dts],
      options: { strict: true, noEmit: true, skipLibCheck: true, moduleResolution: ts.ModuleResolutionKind.Bundler, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, types: [] }
    })
    const checker = program.getTypeChecker()
    const moduleSymbol = checker.getSymbolAtLocation(program.getSourceFile(dts))
    const exported = checker.getExportsOfModule(moduleSymbol)
    const valueExports = exported
      .filter(sym => (checker.getAliasedSymbol ? sym : sym).flags & (ts.SymbolFlags.Value))
      .map(sym => sym.getName())

    it('declares every runtime export, and nothing that does not exist at runtime', () => {
      expect(valueExports.sort()).toEqual(Object.keys(lib).sort())
    })

    const components = Object.entries(lib).filter(([, v]) => v && typeof v === 'object' && ('props' in v || 'setup' in v || 'render' in v))

    function declaredMembers(name, argIndex) {
      const sym = exported.find(e => e.getName() === name)
      const type = checker.getTypeOfSymbolAtLocation(sym, sym.valueDeclaration)
      const arg = type.aliasTypeArguments?.[argIndex]
      return arg ? checker.getPropertiesOfType(arg).map(p => p.getName()).sort() : []
    }

    it.each(components.map(([name]) => [name]))('%s: declared props match the component props', (name) => {
      const runtime = Object.keys(lib[name].props || {}).sort()
      expect(declaredMembers(name, 0)).toEqual(runtime)
    })

    it.each(components.map(([name]) => [name]))('%s: declared emits match the component emits', (name) => {
      const runtime = [...(Array.isArray(lib[name].emits) ? lib[name].emits : Object.keys(lib[name].emits || {}))].sort()
      expect(declaredMembers(name, 7)).toEqual(runtime)
    })
  })
})
