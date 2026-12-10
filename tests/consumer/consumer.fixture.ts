// A realistic TypeScript consumer of the library, written the way
// docs/integration.md shows it. It is compiled (never executed) by
// typeDeclarations.test.js against src/index.d.ts. Lines marked
// "expect-error" lines must NOT compile: they prove the types are not just `any`.
import { createApp, h, ref } from 'vue'
import {
  OntoFormPlugin, MetadataForm, MetadataViewer, OntoViewer, ExportPanel, ImportPanel,
  StandardSelector, ValidationReport, DistributionModal,
  FormConfigResolver, ViewConfigResolver, VocabularyLoader, RDFImporter, RDFExporter,
  SHACLValidationService, FileUploader,
  configure, assetUrl, BUILTIN_STANDARDS,
  registerValidator, registerCompute, registerTransform, registerVisibility, suggestionsStore
} from '@reicharm/onto-form'
import type {
  FormConfig, ViewConfig, FormData, FieldConfig, FormContext, LabelOverrides, ValidationResult
} from '@reicharm/onto-form'

// ── Setup ─────────────────────────────────────────────────────────────────────
configure({
  assetsBaseUrl: '/ontoform-assets/',
  extend: {
    validators: { isEven: (v, lang) => (Number(v) % 2 === 0 ? [] : [lang === 'de' ? 'Ungerade' : 'Odd']) },
    computes: { today: () => new Date().toISOString().slice(0, 10) },
    transforms: { upper: { display: (s) => String(s).toUpperCase(), encode: (d) => String(d).toLowerCase() } },
    visibility: { always: () => true }
  }
})
registerValidator('isOdd', (v) => (Number(v) % 2 === 1 ? [] : ['even']))
registerValidator({ a: () => [], b: () => [] })
registerCompute('c', (formData, lang, fieldId) => `${fieldId}:${lang}:${Object.keys(formData).length}`)
registerTransform('t', { display: (s) => s, encode: (d) => d })
registerVisibility('v', (formData) => 'x' in formData)
const url: string = assetUrl('shacl/dcat-ap-at.ttl')
const standards: string[] = BUILTIN_STANDARDS.map(s => s.id)

const app = createApp({})
app.use(OntoFormPlugin)

suggestionsStore.setUserContext({ 'dct:publisher': [{ 'foaf:name': 'Stadt Wien' }] })
suggestionsStore.save('dct:publisher', { 'foaf:name': 'x' })
suggestionsStore.clear('dct:publisher')
suggestionsStore.setUserContext(null)

// ── Resolve a config, with and without options ────────────────────────────────
async function main(): Promise<void> {
  const config: FormConfig = await new FormConfigResolver().resolve('dcat-ap-at')
  const translated: FormConfig = await new FormConfigResolver().resolve('dzg', {
    translations: { de: { 'field.dct:title.label': 'Titel' } }
  })
  const viewConfig: ViewConfig = await new ViewConfigResolver().resolve('dcat-ap-at')
  const rootClass: string | undefined = config.rootClass
  const prefixes: Record<string, string> | undefined = config.prefixes
  const fields: Record<string, FieldConfig> = config.fields

  // ── Export: documented form (resolved config) and positional form ───────────
  const exporter = new RDFExporter()
  const formData: FormData = { 'dcat:byteSize': 1 }
  const t1: string = exporter.toTurtle(formData, config)
  const j1: string = exporter.toJSONLD(formData, config)
  const x1: string = exporter.toRDFXML(formData, config)
  const t2: string = exporter.toTurtle(formData, 'dzg', 'dcat:Dataset', prefixes, fields)
  const j2: string = exporter.toJSONLD(formData, 'dzg')
  void [t1, j1, x1, t2, j2, translated, viewConfig, rootClass, url, standards]

  // ── Import ──────────────────────────────────────────────────────────────────
  const importer = new RDFImporter()
  const a: FormData = importer.fromJSONLD('{}', config)
  const b: FormData = importer.fromRDFXML('<x/>', config)
  const c: FormData = await importer.fromTurtle('', config)
  const d: FormData = importer.fromJSONLD('{}', viewConfig) // the viewer imports with a ViewConfig
  const e: FormData = importer.fromJSONLD('{}')
  void [a, b, c, d, e]

  // ── Other services ──────────────────────────────────────────────────────────
  const result: ValidationResult = await new SHACLValidationService().validate('', formData, config)
  const options = await new VocabularyLoader().load('/vocabularies/x.json', '/vocabularies/y.json')
  void [result.valid, result.violations[0]?.messageDe, options[0]?.label.de]
  FileUploader.setUploadHandler(async (file, cfg, ctx) => `${file.name}:${cfg.uploadUrl}:${ctx?.datasetId}`)
  FileUploader.setAuthProvider(null)

  // ── Field config: every field type the library produces ─────────────────────
  const numeric: FieldConfig = { id: 'dcat:byteSize', type: 'number', datatype: 'xsd:nonNegativeInteger', label: { de: 'Größe' } }
  void numeric

  // ── Components, as a host renders them ──────────────────────────────────────
  const model = ref<FormData>({})
  const labels: LabelOverrides = { validate: 'Prüfen', export: { de: 'Exportieren', en: 'Export' } }
  const context: FormContext = { catalogId: 'c', datasetId: 'd', mode: 'edit' }
  h(MetadataForm, {
    config, lang: 'de', modelValue: model.value, wizard: true, labels, context, draftAction: true,
    'onUpdate:modelValue': (v: FormData) => { model.value = v },
    onExport: (payload?: { draft: boolean }) => { void payload?.draft }
  })
  h(MetadataViewer, { config, modelValue: model.value, lang: 'en' })
  h(OntoViewer, { standard: 'dcat-ap-at', data: model.value, lang: 'de', labels: { x: 'y' } })
  h(OntoViewer, { config: viewConfig, dataUrl: '/d.ttl', dataFormat: 'turtle' })
  h(OntoViewer, { config: viewConfig, dataUrl: '/d.json', dataFormat: 'json' })
  h(ExportPanel, { formData: model.value, standard: 'dzg', rootClass: 'dcat:Dataset', prefixes: {}, fields, lang: 'de', preview: true, onClose: () => {} })
  h(ImportPanel, { config, lang: 'de', onImport: (fd: FormData) => void fd, onClose: () => {} })
  h(StandardSelector, { standards: BUILTIN_STANDARDS, modelValue: 'dzg', label: 'Standard', 'onUpdate:modelValue': (v: string) => void v })
  h(ValidationReport, { violations: result.violations, lang: 'de', onClose: () => {}, onNavigate: (p: { fieldId: string; groupId: string }) => void p })
  h(DistributionModal, {
    field: fields['dcat:distribution'], modelValue: {}, lang: 'de', show: true,
    uploadConfig: null, context, onSave: (dist: Record<string, unknown>) => void dist, onCancel: () => {}
  })

  // ── These must be rejected by the compiler ──────────────────────────────────
  // @ts-expect-error assetsBaseUrl must be a string
  configure({ assetsBaseUrl: 5 })
  // @ts-expect-error formData is required
  exporter.toTurtle()
  // @ts-expect-error wizard is a boolean
  h(MetadataForm, { config, wizard: 'yes' })
  // @ts-expect-error a validator returns string[]
  registerValidator('bad', () => 'not an array')
}
void main
