// Public API for the OntoForm library build.
// Import this file when embedding OntoForm as a component in another Vue project.

// Default values for every CSS custom property OntoForm's components consume
// (--color-primary, --radius-sm, --font-size-base, ...). Only :root variable
// definitions — no element selectors — so it's safe to ship globally; host
// apps override individual tokens by redefining them under .ontoform (see
// docs/integration.md). Without this, onto-form.css would only ever
// *reference* var(--color-primary) etc. without defining it anywhere.
import './styles/theme.css'

// ── Main component ────────────────────────────────────────────────────────────
export { default as MetadataForm }   from './components/MetadataForm.vue'
export { default as MetadataViewer } from './components/MetadataViewer.vue'

// ── Sub-components (host apps may need to render these standalone) ─────────────
export { default as ValidationReport }   from './components/ValidationReport.vue'
export { default as ExportPanel }        from './components/ExportPanel.vue'
export { default as ImportPanel }        from './components/ImportPanel.vue'
export { default as StandardSelector }   from './components/StandardSelector.vue'
export { default as DistributionModal }  from './components/DistributionModal.vue'

// ── Services ──────────────────────────────────────────────────────────────────
export { FormConfigResolver }       from './services/FormConfigResolver.js'
export { VocabularyLoader }         from './services/VocabularyLoader.js'
export { RDFImporter }              from './services/RDFImporter.js'
export { RDFExporter }              from './services/RDFExporter.js'
export { SHACLValidationService }   from './services/SHACLValidationService.js'
export { FileUploader }             from './services/FileUploader.js'

// ── Configuration ─────────────────────────────────────────────────────────────
export { configure, assetUrl }        from './config/ontoFormConfig.js'
export { BUILTIN_STANDARDS }          from './config/builtinStandards.js'

// ── Extension points ──────────────────────────────────────────────────────────
// Use these for fine-grained registration, or pass all at once via configure({ extend }).
// applyComputes/applyGenerates are the data-level auto-fill functions MetadataForm
// runs internally; export them for host apps with their own data flow.
export { registerValidator }  from './config/fieldValidators.js'
<<<<<<< Updated upstream
export { registerCompute, applyComputes }  from './config/fieldComputes.js'
export { registerTransform }                 from './config/fieldTransforms.js'
export { registerVisibility }                from './config/fieldVisibility.js'
export { generateId, applyGenerates }        from './config/idGenerators.js'
=======
export { registerCompute }    from './config/fieldComputes.js'
export { applyComputes }      from './config/fieldComputes.js'
export { registerTransform }  from './config/fieldTransforms.js'
export { registerVisibility } from './config/fieldVisibility.js'
>>>>>>> Stashed changes

// ── OntoViewer ────────────────────────────────────────────────────────────────
export { default as OntoViewer } from './components/viewer/OntoViewer.vue'
export { ViewConfigResolver } from './services/ViewConfigResolver.js'

// ── Vue plugin (optional: registers MetadataForm globally) ────────────────────
import MetadataForm from './components/MetadataForm.vue'
import OntoViewer from './components/viewer/OntoViewer.vue'

export const OntoFormPlugin = {
  install(app) {
    app.component('MetadataForm', MetadataForm)
    app.component('OntoViewer', OntoViewer)
  }
}
