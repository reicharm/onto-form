import { describe, it, expect } from 'vitest'
import { idGenerators, generateId, applyGenerates } from '../../src/config/idGenerators.js'

describe('idGenerators.uuid', () => {
  it('returns a valid UUID string', () => {
    const id = idGenerators.uuid()
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
  })

  it('prepends prefix when provided', () => {
    const id = idGenerators.uuid({ prefix: 'https://data.gv.at/dataset/' })
    expect(id).toMatch(/^https:\/\/data\.gv\.at\/dataset\/[0-9a-f-]{36}$/)
  })

  it('produces unique values on each call', () => {
    const a = idGenerators.uuid()
    const b = idGenerators.uuid()
    expect(a).not.toBe(b)
  })
})

describe('idGenerators.slugDate', () => {
  it('starts with today\'s date in YYYY-MM-DD format', () => {
    const id = idGenerators.slugDate()
    const today = new Date().toISOString().slice(0, 10)
    expect(id).toMatch(new RegExp(`^${today}-[0-9a-f]{4}$`))
  })

  it('prepends prefix when provided', () => {
    const id = idGenerators.slugDate({ prefix: 'https://example.org/' })
    expect(id).toMatch(/^https:\/\/example\.org\/\d{4}-\d{2}-\d{2}-[0-9a-f]{4}$/)
  })
})

describe('idGenerators.nanoid', () => {
  it('returns a string of the default length (21)', () => {
    const id = idGenerators.nanoid()
    expect(id).toHaveLength(21)
  })

  it('returns a string of custom length', () => {
    const id = idGenerators.nanoid({ length: 10 })
    expect(id).toHaveLength(10)
  })

  it('only uses URL-safe characters', () => {
    const id = idGenerators.nanoid()
    expect(id).toMatch(/^[A-Za-z0-9_-]+$/)
  })

  it('prepends prefix when provided', () => {
    const id = idGenerators.nanoid({ prefix: 'https://x.org/', length: 8 })
    expect(id).toMatch(/^https:\/\/x\.org\/[A-Za-z0-9_-]{8}$/)
  })
})

describe('generateId', () => {
  it('resolves with the generated value', async () => {
    const id = await generateId('uuid')
    expect(id).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('passes opts to the generator', async () => {
    const id = await generateId('uuid', { prefix: 'https://p/' })
    expect(id).toMatch(/^https:\/\/p\//)
  })

  it('returns null and warns for an unknown generator', async () => {
    const id = await generateId('nonexistent')
    expect(id).toBeNull()
  })
})

describe('applyGenerates', () => {
  const field = (extra = {}) => ({
    id: 'dct:identifier',
    generate: 'uuid',
    generateOptions: { prefix: 'https://data.gv.at/dataset/' },
    ...extra
  })

  it('fills an empty generate field', async () => {
    const config = { fields: { 'dct:identifier': field() } }
    const result = await applyGenerates(config, { 'dct:identifier': '' })
    expect(result['dct:identifier']).toMatch(/^https:\/\/data\.gv\.at\/dataset\/[0-9a-f-]{36}$/)
  })

  it('fills hidden (visible: false) fields too', async () => {
    const config = { fields: { 'dct:identifier': field({ visible: false }) } }
    const result = await applyGenerates(config, { 'dct:identifier': '' })
    expect(result['dct:identifier']).toMatch(/^https:\/\/data\.gv\.at\/dataset\/[0-9a-f-]{36}$/)
  })

  it('adds the value when the field is missing from the data', async () => {
    const config = { fields: { 'dct:identifier': field() } }
    const result = await applyGenerates(config, { 'dct:title': 'x' })
    expect(result['dct:identifier']).toMatch(/^https:\/\/data\.gv\.at\/dataset\//)
    expect(result['dct:title']).toBe('x')
  })

  it('preserves existing values (no overwrite)', async () => {
    const config = { fields: { 'dct:identifier': field() } }
    const fd = { 'dct:identifier': 'https://example.org/my-dataset' }
    const result = await applyGenerates(config, fd)
    expect(result).toBe(fd)
    expect(result['dct:identifier']).toBe('https://example.org/my-dataset')
  })

  it('returns the same formData reference when nothing was filled', async () => {
    const config = { fields: { 'dct:identifier': field() } }
    const fd = { 'dct:identifier': 'https://example.org/x' }
    const result = await applyGenerates(config, fd)
    expect(result).toBe(fd)
  })

  it('skips fields without a generate key', async () => {
    const config = { fields: { 'dct:title': { id: 'dct:title', type: 'text' } } }
    const fd = { 'dct:title': '' }
    const result = await applyGenerates(config, fd)
    expect(result).toBe(fd)
  })

  it('warns and continues on unknown generators', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const config = { fields: { 'dct:identifier': field({ generate: 'nonexistent' }) } }
    const result = await applyGenerates(config, { 'dct:identifier': '' })
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('nonexistent'))
    expect(result).toEqual({ 'dct:identifier': '' })
    warn.mockRestore()
  })

  it('handles missing config or fields map', async () => {
    const fd = { 'dct:identifier': '' }
    expect(await applyGenerates({}, fd)).toBe(fd)
    expect(await applyGenerates(null, fd)).toBe(fd)
  })

  it('generates independent values for multiple empty generate fields', async () => {
    const config = {
      fields: {
        'dct:identifier': field(),
        'other:id': { id: 'other:id', generate: 'nanoid' }
      }
    }
    const result = await applyGenerates(config, { 'dct:identifier': '', 'other:id': '' })
    expect(result['dct:identifier']).toMatch(/^https:\/\/data\.gv\.at\/dataset\//)
    expect(result['other:id']).toHaveLength(21)
  })
})
