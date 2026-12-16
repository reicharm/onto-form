import type { App, DefineComponent } from 'vue'

// ── Primitive types ────────────────────────────────────────────────────────────

/** Language code, e.g. 'de' | 'en' */
export type LangCode = string

/** A multilingual label map, e.g. { de: 'Titel', en: 'Title' } */
export type LangMap = Record<LangCode, string>

/** A single langstring item in a repeatable langstring field */
export interface LangStringItem {
  value: string
  lang: LangCode
}

/** DCAT standard ID — the built-in IDs are the ids in BUILTIN_STANDARDS. */
export type Standard = 'dcat-ap-at' | 'dcat-ap-at-easy' | 'dzg' | string

// ── Form data types ────────────────────────────────────────────────────────────

/** Distribution sub-object stored under dcat:distribution */
export interface DistributionData {
  'rdf:type'?: string
  'dcat:accessURL'?: string
  'dcat:downloadURL'?: string
  'dct:title'?: string
  'dct:description'?: string
  'dct:format'?: string
  'dct:license'?: string
  [key: string]: unknown
}

/** Form data as a flat key→value map keyed by RDF predicates */
export type FormData = Record<string, unknown>

// ── Configuration types ────────────────────────────────────────────────────────

/** Vocabulary option used in select / multiselect fields */
export interface VocabOption {
  value: string
  label: LangMap
}

/** Sub-field definition for object-type fields */
export interface SubFieldConfig {
  id: string
  type: string
  label?: LangMap
  hint?: LangMap
  required?: boolean
  [key: string]: unknown
}

/** File upload configuration block */
export interface FileUploadConfig {
  /** Required unless a custom upload handler is registered (FileUploader.setUploadHandler). */
  uploadUrl?: string
  method?: 'POST' | 'PUT'
  formField?: string
  responseType?: 'text' | 'json'
  responseUrlField?: string
  /** File extensions (e.g. [".pdf", ".csv"]) the drop-zone accepts. Unset allows any file. */
  acceptTypes?: string[]
  headers?: Record<string, string>
  auth?: {
    type?: 'bearer' | 'apikey' | 'basic' | 'oauth2cc' | string
  }
}

/** Embedding-app context passed to MetadataForm and forwarded down to the
 * file-upload handler (see FileUploader.setUploadHandler). Opaque to
 * OntoForm itself - shape is whatever the embedding app and its handler
 * agree on (catalogId/datasetId/mode are the common case). */
export interface FormContext {
  catalogId?: string
  datasetId?: string
  mode?: 'create' | 'edit'
  acceptTypes?: string[]
  /** Explicit false hides the file-upload widget regardless of the
   * static per-profile config.fileUpload.enabled - e.g. when this
   * deployment hasn't configured an upload backend. */
  fileUploadEnabled?: boolean
  [key: string]: unknown
}

/** A single field definition after SHACL + UI config merge */
export interface FieldConfig {
  id: string
  type:
    | 'text'
    | 'textarea'
    | 'langstring'
    | 'select'
    | 'multiselect'
    | 'searchselect'
    | 'uri'
    | 'date'
    | 'object'
    | 'distribution-editor'
    | 'map'
    | string
  label: LangMap
  hint?: LangMap
  required?: boolean
  multiple?: boolean
  multiline?: boolean
  visible?: boolean
  order?: number
  options?: VocabOption[]
  optionsSource?: string
  optionsSourceFallback?: string
  subFields?: SubFieldConfig[]
  transform?: string
  transformOptions?: Record<string, string>
  compute?: string
  validate?: string
  remember?: boolean
  visibleIf?: string
  requiredIf?: string
  fileUpload?: FileUploadConfig
  [key: string]: unknown
}

/** A field group (wizard step) */
export interface FieldGroup {
  id: string
  label: LangMap
  fields: string[]
  visible?: boolean
}

/** Resolved form configuration returned by FormConfigResolver */
export interface FormConfig {
  standard: Standard
  version?: string
  /** The SHACL file the fields were resolved from — differs from standard
   *  when a profile reuses another profile's shapes. */
  shaclSource?: string
  rootClass?: string
  /** @prefix declarations of the loaded SHACL document (prefix → namespace).
   *  RDFImporter/RDFExporter use it so the profile's compact IRIs
   *  (e.g. dzg:, dcatat:) resolve. */
  prefixes?: Record<string, string>
  groups: FieldGroup[]
  fields: Record<string, FieldConfig>
  vocabWarnings: Array<{ field: string; message: string }>
  showProgress?: boolean
}

/** Label override map for MetadataForm (keys: validate, validateAriaLabel,
 *  export, exportDraft) */
export type LabelOverrides = Partial<
  Record<'validate' | 'validateAriaLabel' | 'export' | 'exportDraft' | string, string | LangMap>
>

// ── View config types (OntoViewer) ────────────────────────────────────────────

/** A tab of a "tabs" section in the view config */
export interface ViewTab {
  id?: string
  label?: LangMap
  fields?: string[]
  sections?: ViewSection[]
  [key: string]: unknown
}

/** A section of the view config — either a flat "section" or a "tabs"
 *  container with nested sections. */
export interface ViewSection {
  id?: string
  type?: 'section' | 'tabs' | string
  label?: LangMap
  fields?: string[]
  tabs?: ViewTab[]
  sections?: ViewSection[]
  [key: string]: unknown
}

/** Resolved view configuration returned by ViewConfigResolver (OntoViewer) */
export interface ViewConfig {
  standard: Standard
  version?: string
  rootClass?: string
  sections: ViewSection[]
  fields: Record<string, FieldConfig>
  vocabWarnings: Array<{ field: string; message: string }>
  prefixes?: Record<string, string>
}

// ── SHACL validation types ─────────────────────────────────────────────────────

export type ViolationSeverity = 'violation' | 'warning' | 'info'

export interface Violation {
  fieldId: string
  groupId?: string
  fieldLabel?: LangMap
  constraint: string
  severity: ViolationSeverity
  messageDe: string
  messageEn: string
  /** IRI of the sh:Property node the constraint was taken from. */
  shapeRef?: string
}

export interface ValidationResult {
  valid: boolean
  violations: Violation[]
}

// ── Standard descriptor ────────────────────────────────────────────────────────

export interface StandardDescriptor {
  id: Standard
  label: string
}

// ── Extension point signatures ─────────────────────────────────────────────────

export type ValidatorFn = (value: unknown, lang: LangCode) => string[]
export type ComputeFn = (formData: FormData, lang: LangCode, fieldId: string) => unknown
export interface TransformPair {
  display(storedValue: unknown, opts?: Record<string, string>): unknown
  encode(displayValue: unknown, opts?: Record<string, string>, storedValue?: unknown): unknown
}
export type VisibilityFn = (formData: FormData) => boolean

// ── configure() options ────────────────────────────────────────────────────────

export interface ConfigureOptions {
  assetsBaseUrl?: string
  extend?: {
    validators?: Record<string, ValidatorFn>
    computes?: Record<string, ComputeFn>
    transforms?: Record<string, TransformPair>
    visibility?: Record<string, VisibilityFn>
  }
}

// ── Services ───────────────────────────────────────────────────────────────────

/** Optional arguments for the config resolvers */
export interface ResolveOptions {
  /** Translation overrides keyed by language code, each a flat map like
   *  { 'field.dct:title.label': 'Titel', 'group.basic.label': '…' }.
   *  Standard-scoped keys ('dcat-ap-at.field.…') override generic ones. */
  translations?: Record<LangCode, Record<string, string>>
}

export declare class FormConfigResolver {
  resolve(standard: Standard, options?: ResolveOptions): Promise<FormConfig>
}

export declare class ViewConfigResolver {
  resolve(standard: Standard, options?: ResolveOptions): Promise<ViewConfig>
}

export declare class VocabularyLoader {
  load(source: string, fallback?: string): Promise<VocabOption[]>
}

export declare class RDFImporter {
  fromJSONLD(text: string, config?: FormConfig | null): FormData
  fromRDFXML(text: string, config?: FormConfig | null): FormData
  fromTurtle(text: string, config?: FormConfig | null): Promise<FormData>
}

// All three serializers accept the second argument in two shapes (the
// positional arguments after a resolved config are ignored at runtime):
//   1. the resolved form config — rootClass, prefixes and field metadata
//      (numeric datatypes) are taken from it:
//        exporter.toTurtle(formData, formConfig)
//   2. the positional form:
//        exporter.toTurtle(formData, standard, rootClass, prefixes, fields)
export declare class RDFExporter {
  toJSONLD(formData: FormData, config?: FormConfig): string
  toJSONLD(formData: FormData, standard?: Standard, rootClass?: string, prefixes?: Record<string, string>, fields?: Record<string, FieldConfig>): string
  toTurtle(formData: FormData, config?: FormConfig): string
  toTurtle(formData: FormData, standard?: Standard, rootClass?: string, prefixes?: Record<string, string>, fields?: Record<string, FieldConfig>): string
  toRDFXML(formData: FormData, config?: FormConfig): string
  toRDFXML(formData: FormData, standard?: Standard, rootClass?: string, prefixes?: Record<string, string>, fields?: Record<string, FieldConfig>): string
}

export declare class SHACLValidationService {
  validate(ttl: string, formData: FormData, config: FormConfig): Promise<ValidationResult>
}

export declare class FileUploader {
  static setAuthProvider(
    providerFn: ((config: FileUploadConfig) => Promise<Record<string, string>>) | null
  ): void
  static setUploadHandler(
    handlerFn: ((file: File, config: FileUploadConfig, context: FormContext | null) => Promise<string>) | null
  ): void
  upload(file: File, config: FileUploadConfig, context?: FormContext | null): Promise<string>
}

// ── Configuration functions ────────────────────────────────────────────────────

export declare function configure(options?: ConfigureOptions): void
export declare function assetUrl(path: string): string

// ── Extension registration ─────────────────────────────────────────────────────

export declare function registerValidator(
  nameOrMap: string | Record<string, ValidatorFn>,
  fn?: ValidatorFn
): void

export declare function registerCompute(
  nameOrMap: string | Record<string, ComputeFn>,
  fn?: ComputeFn
): void

/**
 * Apply all compute functions declared in the config to the given form data.
 * Returns the same formData object unchanged when no field changed, otherwise
 * a new object with updated values.
 */
export declare function applyComputes(
  config: FormConfig | null | undefined,
  formData: FormData,
  lang: LangCode
): FormData

export declare function registerTransform(
  nameOrMap: string | Record<string, TransformPair>,
  transform?: TransformPair
): void

export declare function registerVisibility(
  nameOrMap: string | Record<string, VisibilityFn>,
  fn?: VisibilityFn
): void

// ── Data-level auto-fill ───────────────────────────────────────────────────────
// The function MetadataForm applies in handleExport() before the "export"
// event — so hidden fields ("visible": false) are filled too, because the
// function covers every field of the config regardless of visibility.
// Also exported for host apps with their own data flow.

/** Apply all "compute" functions and fill all empty "generate" fields of a
 *  config. Runs for every field, including hidden ones. Returns a new object
 *  if anything changed, otherwise the same reference. Async because generators
 *  may be async. */
export declare function applyComputes(
  config: FormConfig,
  formData: FormData,
  lang: LangCode
): Promise<FormData>

/** Fill all "generate" fields with an empty value using their ID generator.
 *  Returns a new object if any field was filled, otherwise the same reference. */
export declare function applyGenerates(
  config: FormConfig,
  formData: FormData
): Promise<FormData>

/** Run a named ID generator (the "generate" option of a field) with its
 *  "generateOptions" and return the generated value. Resolves to null when
 *  the generator name is unknown. */
export declare function generateId(
  name: string,
  opts?: Record<string, unknown>
): Promise<string | null>

// ── Built-in standards ────────────────────────────────────────────────────────

export declare const BUILTIN_STANDARDS: StandardDescriptor[]

// ── Vue plugin ─────────────────────────────────────────────────────────────────

export declare const OntoFormPlugin: { install(app: App): void }

// ── Components ─────────────────────────────────────────────────────────────────

/** Read-only viewer for RDF metadata based on a FormConfig + FormData */
export declare const MetadataViewer: DefineComponent<
  {
    config: FormConfig
    modelValue?: FormData
    lang?: string
  }
>

/** Read-only dataset viewer — resolves its own view config from the standard
 *  (or accepts a pre-resolved one) and loads data directly or from a dataUrl. */
export declare const OntoViewer: DefineComponent<
  {
    standard?: string
    config?: ViewConfig | null
    data?: FormData | null
    dataUrl?: string | null
    /** 'jsonld' | 'turtle' | 'rdfxml' | 'json' — detected from the
     *  Content-Type header when omitted. */
    dataFormat?: string
    lang?: string
    labels?: Record<string, string | LangMap>
  }
>

/** Main metadata editor component */
export declare const MetadataForm: DefineComponent<
  {
    config?: FormConfig
    lang?: string
    modelValue?: FormData
    wizard?: boolean
    labels?: LabelOverrides
    /** Adds a second submit button ("Save as draft") next to the export
     *  button; the `export` event carries which one was used. */
    draftAction?: boolean
    /** Opaque embedding-app context, forwarded to distribution-editor fields'
     * file-upload handler - see FileUploadConfig/FileUploader.setUploadHandler. */
    context?: FormContext | null
  },
  {},
  {},
  {},
  {},
  {},
  {},
  {
    'update:modelValue': (value: FormData) => void
    export: (payload: { draft: boolean }) => void
  }
>

/** SHACL validation result panel */
export declare const ValidationReport: DefineComponent<
  {
    violations?: Violation[]
    lang?: string
  },
  {},
  {},
  {},
  {},
  {},
  {},
  {
    close: () => void
    navigate: (payload: { fieldId: string; groupId: string }) => void
  }
>

/** RDF export modal (JSON-LD / Turtle / RDF-XML) */
export declare const ExportPanel: DefineComponent<
  {
    formData?: FormData
    standard?: string
    rootClass?: string
    prefixes?: Record<string, string>
    fields?: Record<string, FieldConfig>
    lang?: string
    preview?: boolean
  },
  {},
  {},
  {},
  {},
  {},
  {},
  {
    close: () => void
  }
>

/** RDF import modal (JSON-LD / Turtle / RDF-XML) */
export declare const ImportPanel: DefineComponent<
  {
    config?: FormConfig
    lang?: string
  },
  {},
  {},
  {},
  {},
  {},
  {},
  {
    import: (formData: FormData) => void
    close: () => void
  }
>

/** Standard (DCAT profile) selector dropdown */
export declare const StandardSelector: DefineComponent<
  {
    standards?: StandardDescriptor[]
    modelValue?: string
    label?: string
  },
  {},
  {},
  {},
  {},
  {},
  {},
  {
    'update:modelValue': (value: string) => void
  }
>

/** Distribution editor dialog */
export declare const DistributionModal: DefineComponent<
  {
    /** The distribution-editor field the dialog edits (provides subFields). */
    field: FieldConfig
    modelValue?: DistributionData
    lang?: string
    show?: boolean
    uploadConfig?: FileUploadConfig | null
    context?: FormContext | null
  },
  {},
  {},
  {},
  {},
  {},
  {},
  {
    save: (distribution: DistributionData) => void
    cancel: () => void
  }
>
