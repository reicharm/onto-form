import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import DistributionForm from '../../src/components/fields/DistributionForm.vue'
import { FileUploader } from '../../src/services/FileUploader.js'

const FIELD = {
  id: 'dcat:distribution',
  subFields: [
    { id: 'dcat:accessURL', type: 'uri', label: { de: 'Zugangs-URL', en: 'Access URL' } },
    { id: 'dct:title', type: 'text', label: { de: 'Titel', en: 'Title' } }
  ]
}

function makeFile(name = 'test.csv') {
  return new File(['a,b'], name, { type: 'text/csv' })
}

async function selectFile(wrapper, file) {
  const input = wrapper.find('input[type="file"]')
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  await input.trigger('change')
}

afterEach(() => {
  FileUploader.setUploadHandler(null)
})

describe('DistributionForm — upload context', () => {
  it('passes catalogId/datasetId from context, plus the distribution\'s existingAccessUrl, to the upload handler', async () => {
    const handler = vi.fn().mockResolvedValue('https://store.example.com/new.csv')
    FileUploader.setUploadHandler(handler)

    const w = mount(DistributionForm, {
      props: {
        field: FIELD,
        modelValue: { 'dcat:accessURL': 'https://store.example.com/old.csv', 'dct:title': '' },
        lang: 'de',
        uploadConfig: { enabled: true },
        context: { catalogId: 'cat-1', datasetId: 'ds-1', mode: 'edit' }
      }
    })

    await selectFile(w, makeFile())
    await w.find('.btn-upload').trigger('click')
    await vi.waitFor(() => expect(handler).toHaveBeenCalled())

    expect(handler).toHaveBeenCalledWith(
      expect.any(File),
      { enabled: true },
      { catalogId: 'cat-1', datasetId: 'ds-1', mode: 'edit', existingAccessUrl: 'https://store.example.com/old.csv' }
    )
  })

  it('reports no existingAccessUrl for a distribution that has none yet', async () => {
    const handler = vi.fn().mockResolvedValue('https://store.example.com/new.csv')
    FileUploader.setUploadHandler(handler)

    const w = mount(DistributionForm, {
      props: {
        field: FIELD,
        modelValue: { 'dcat:accessURL': '', 'dct:title': '' },
        lang: 'de',
        uploadConfig: { enabled: true },
        context: { catalogId: 'cat-1' }
      }
    })

    await selectFile(w, makeFile())
    await w.find('.btn-upload').trigger('click')
    await vi.waitFor(() => expect(handler).toHaveBeenCalled())

    expect(handler.mock.calls[0][2]).toMatchObject({ existingAccessUrl: null })
  })

  it('writes the resolved URL into dcat:downloadURL and, when empty, dcat:accessURL too', async () => {
    FileUploader.setUploadHandler(async () => 'https://store.example.com/new.csv')

    const w = mount(DistributionForm, {
      props: {
        field: FIELD,
        modelValue: { 'dcat:accessURL': '', 'dct:title': '' },
        lang: 'de',
        uploadConfig: { enabled: true }
      }
    })

    await selectFile(w, makeFile())
    await w.find('.btn-upload').trigger('click')
    await vi.waitFor(() => expect(w.emitted('update:modelValue')).toBeTruthy())

    const updated = w.emitted('update:modelValue').at(-1)[0]
    expect(updated['dcat:downloadURL']).toBe('https://store.example.com/new.csv')
    expect(updated['dcat:accessURL']).toBe('https://store.example.com/new.csv')
  })
})

describe('DistributionForm — runtime enable/disable', () => {
  it('shows the upload widget when the static config enables it', () => {
    const w = mount(DistributionForm, {
      props: { field: FIELD, modelValue: {}, lang: 'de', uploadConfig: { enabled: true } },
    })
    expect(w.find('.upload-section').exists()).toBe(true)
  })

  it('hides the widget when the static config does not enable it', () => {
    const w = mount(DistributionForm, {
      props: { field: FIELD, modelValue: {}, lang: 'de', uploadConfig: { enabled: false } },
    })
    expect(w.find('.upload-section').exists()).toBe(false)
  })

  it('context.fileUploadEnabled: false hides the widget even though the static config enables it', () => {
    const w = mount(DistributionForm, {
      props: {
        field: FIELD,
        modelValue: {},
        lang: 'de',
        uploadConfig: { enabled: true },
        context: { fileUploadEnabled: false }
      },
    })
    expect(w.find('.upload-section').exists()).toBe(false)
  })

  it('omitting context.fileUploadEnabled falls back to the static config', () => {
    const w = mount(DistributionForm, {
      props: { field: FIELD, modelValue: {}, lang: 'de', uploadConfig: { enabled: true }, context: { catalogId: 'cat-1' } },
    })
    expect(w.find('.upload-section').exists()).toBe(true)
  })
})

describe('DistributionForm — accepted file types', () => {
  it('rejects a file whose extension is not in context.acceptTypes without calling the handler', async () => {
    const handler = vi.fn()
    FileUploader.setUploadHandler(handler)

    const w = mount(DistributionForm, {
      props: {
        field: FIELD,
        modelValue: {},
        lang: 'de',
        uploadConfig: { enabled: true },
        context: { acceptTypes: ['.pdf', '.docx'] }
      }
    })

    await selectFile(w, makeFile('report.exe'))

    expect(w.find('.drop-zone').classes()).toContain('error')
    expect(w.text()).toContain('.pdf')
    expect(handler).not.toHaveBeenCalled()
  })

  it('accepts a file matching one of the configured extensions (case-insensitive)', async () => {
    const w = mount(DistributionForm, {
      props: {
        field: FIELD,
        modelValue: {},
        lang: 'de',
        uploadConfig: { enabled: true, acceptTypes: ['.PDF'] }
      }
    })

    await selectFile(w, makeFile('report.pdf'))

    expect(w.find('.drop-zone').classes()).not.toContain('error')
    expect(w.find('.btn-upload').exists()).toBe(true)
  })

  it('context.acceptTypes overrides the static uploadConfig.acceptTypes', async () => {
    const w = mount(DistributionForm, {
      props: {
        field: FIELD,
        modelValue: {},
        lang: 'de',
        uploadConfig: { enabled: true, acceptTypes: ['.pdf'] },
        context: { acceptTypes: ['.csv'] }
      }
    })

    await selectFile(w, makeFile('data.csv'))

    expect(w.find('.drop-zone').classes()).not.toContain('error')
  })

  it('allows any file type when acceptTypes is unset', async () => {
    const w = mount(DistributionForm, {
      props: {
        field: FIELD,
        modelValue: {},
        lang: 'de',
        uploadConfig: { enabled: true }
      }
    })

    await selectFile(w, makeFile('anything.xyz'))

    expect(w.find('.drop-zone').classes()).not.toContain('error')
  })
})
