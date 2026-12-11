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

/** Supported DCAT standards */
export type Standard = 'dcat-ap-at' | 'geodcat' | 'dcat-ap-3' | string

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
    | 'number'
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
  /** RDF property of the field when it differs from the id — lets one property appear in several fields. */
  path?: string
  /** RegExp source: values of a shared property that belong to this field on import. */
  valuePattern?: string
  /** Shown but not editable; filled by defaultValue / compute / generate or by the host. */
  readonly?: boolean
  /** Initial value when the field has none (also for hidden fields). */
  defaultValue?: unknown
  /** Name of an ID generator (idGenerators); run by MetadataForm while the field is empty, also when hidden. */
  generate?: string
  generateOptions?: Record<string, unknown>
  order?: number
  options?: VocabOption[]
  optionsSource?: string
  optionsSourceFallback?: string
  subFields?: SubFieldConfig[]
  transform?: string
  transformOptions?: Record<string, string>
  compute?: string
  validate?: string
  /** Exact xsd: datatype of a `number` field, e.g. "xsd:nonNegativeInteger"; drives min/step, validation and the typed literal on export. */
  datatype?: string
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
  groups: FieldGroup[]
  fields: Record<string, FieldConfig>
  vocabWarnings: Array<{ field: string; message: string }>
  showProgress?: boolean
  rootClass?: string
  /** The SHACL file the fields came from (differs from `standard` for profiles that reuse another shape). */
  shaclSource?: string
  /** The loaded SHACL document's own @prefix declarations (prefix name → namespace IRI). */
  prefixes?: Record<string, string>
  /** Per-shape property constraints from the SHACL file; RDFExporter types values as the shapes require. */
  shapeConstraints?: ShapeConstraints
}

/** Value constraints of one property path in a SHACL shape. */
export interface ShapePropertyConstraint {
  /** Local name of sh:nodeKind ('IRI', 'Literal', 'BlankNodeOrIRI', …) or null. */
  nodeKind: string | null
  /** Allowed sh:datatype values, compact (xsd:date, …). */
  datatypes: string[]
  /** sh:class values, compact. */
  classes: string[]
  /** Shape ids referenced via sh:node. */
  nodes: string[]
}

export interface ShapeConstraints {
  shapes: Record<string, {
    targetClasses: string[]
    props: Record<string, ShapePropertyConstraint>
    value: ShapePropertyConstraint
    extends: string[]
  }>
}

/** Resolved view configuration returned by ViewConfigResolver (read-only display). */
export interface ViewSection {
  id?: string
  type?: 'section' | 'tabs' | string
  label?: LangMap
  fields?: string[]
  tabs?: ViewSection[]
  [key: string]: unknown
}

export interface ViewConfig {
  standard: Standard
  version?: string
  rootClass?: string
  sections: ViewSection[]
  fields: Record<string, FieldConfig>
  vocabWarnings: Array<{ field: string; message: string }>
  prefixes?: Record<string, string>
}

/** What RDFImporter / RDFExporter read from a resolved config. Both FormConfig and ViewConfig satisfy it. */
export interface RdfConfig {
  rootClass?: string
  prefixes?: Record<string, string>
  fields?: Record<string, FieldConfig>
  shapeConstraints?: ShapeConstraints | null
}

/** Label override map for MetadataForm */
export type LabelOverrides = Partial<
  Record<'validate' | 'validateAriaLabel' | 'export' | string, string | LangMap>
>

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

export interface ResolveOptions {
  /** Per-language overrides, e.g. { de: { 'field.dct:title.label': 'Titel' } } */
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
  fromJSONLD(text: string, config?: RdfConfig | null): FormData
  fromRDFXML(text: string, config?: RdfConfig | null): FormData
  fromTurtle(text: string, config?: RdfConfig | null): Promise<FormData>
}

/**
 * Pass the resolved config as the second argument — rootClass, prefixes and
 * fields (which carry the exact xsd: datatype of numeric fields) are read from
 * it. The positional form (standard, rootClass, prefixes, fields) is equivalent.
 */
export declare class RDFExporter {
  toJSONLD(formData: FormData, config?: RdfConfig): string
  toJSONLD(formData: FormData, standard?: Standard, rootClass?: string, prefixes?: Record<string, string>, fields?: Record<string, FieldConfig>, shapeConstraints?: ShapeConstraints | null): string
  toTurtle(formData: FormData, config?: RdfConfig): string
  toTurtle(formData: FormData, standard?: Standard, rootClass?: string, prefixes?: Record<string, string>, fields?: Record<string, FieldConfig>, shapeConstraints?: ShapeConstraints | null): string
  toRDFXML(formData: FormData, config?: RdfConfig): string
  toRDFXML(formData: FormData, standard?: Standard, rootClass?: string, prefixes?: Record<string, string>, fields?: Record<string, FieldConfig>, shapeConstraints?: ShapeConstraints | null): string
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

/**
 * Suggestions for fields with `"remember": true`: values saved from earlier
 * exports (localStorage) plus values the embedding app provides itself.
 */
export declare const suggestionsStore: {
  /** Suggestions from the embedding system, shown before the saved ones; null clears them. */
  setUserContext(contextMap: Record<string, unknown[]> | null): void
  get(fieldId: string): unknown[]
  getFor(field: FieldConfig): unknown[]
  save(fieldId: string, value: unknown): void
  remove(fieldId: string, value: unknown): void
  removeFor(field: FieldConfig, value: unknown): void
  clear(fieldId: string): void
  label(value: unknown): string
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

/** Main metadata editor component */
export declare const MetadataForm: DefineComponent<
  {
    config?: FormConfig
    lang?: string
    modelValue?: FormData
    wizard?: boolean
    labels?: LabelOverrides
    /** Opaque embedding-app context, forwarded to distribution-editor fields'
     * file-upload handler - see FileUploadConfig/FileUploader.setUploadHandler. */
    context?: FormContext | null
    /** Adds a second submit button; both emit `export` with `{ draft }` telling which one was used. */
    draftAction?: boolean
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
    /** RDF type of the exported root node; default 'dcat:Dataset'. */
    rootClass?: string
    /** The loaded SHACL document's prefixes (FormConfig.prefixes), declared in the export. */
    prefixes?: Record<string, string>
    /** Resolved field config (FormConfig.fields), used to type numeric values on export. */
    fields?: Record<string, FieldConfig>
    /** Resolved SHACL constraints (FormConfig.shapeConstraints); values are typed as the shapes require. */
    shapeConstraints?: ShapeConstraints | null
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
    /** The `dcat:distribution` field config; its subFields define the form. */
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

/** Read-only viewer: resolves a standard (or takes a ready ViewConfig) and shows data passed directly or loaded from a URL. */
export declare const OntoViewer: DefineComponent<{
  /** Standard id to resolve a ViewConfig for (ignored when `config` is given). */
  standard?: Standard
  config?: ViewConfig | null
  /** Form data to display. */
  data?: FormData | null
  /** URL of an RDF document to load instead of `data`. */
  dataUrl?: string | null
  /** Format of `dataUrl`: 'json' (JSON-LD), 'turtle' or 'rdfxml'; detected from the response content-type when omitted. */
  dataFormat?: 'json' | 'turtle' | 'rdfxml' | null
  lang?: string
  labels?: LabelOverrides
}>
