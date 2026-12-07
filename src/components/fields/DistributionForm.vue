<template>
  <div class="dist-form">

    <!-- ── File upload widget ── -->
    <div v-if="uploadEnabled" class="upload-section">
      <label>{{ t('dist.upload-label') }}</label>

      <div
        class="drop-zone"
        :class="{ dragging: isDragging, uploading: uploadState === 'uploading', success: uploadState === 'success', error: uploadState === 'error' }"
        @dragover.prevent="isDragging = true"
        @dragleave="isDragging = false"
        @drop.prevent="onDrop"
        @click="fileInput?.click()"
      >
        <input
          ref="fileInput"
          type="file"
          class="hidden-input"
          :accept="acceptTypes?.join(',') || undefined"
          @change="onFileChange"
        />

        <template v-if="uploadState === 'idle'">
          <span class="drop-icon">📂</span>
          <span class="drop-text">{{ t('dist.drop.idle') }}</span>
          <span v-if="acceptTypes?.length" class="drop-accept-hint">{{ acceptTypes.join(', ') }}</span>
        </template>

        <template v-else-if="uploadState === 'selected'">
          <span class="drop-icon">📄</span>
          <span class="drop-text">{{ selectedFile?.name }}</span>
          <span class="drop-size">{{ formatFileSize(selectedFile?.size) }}</span>
        </template>

        <template v-else-if="uploadState === 'uploading'">
          <span class="drop-icon spin">⟳</span>
          <span class="drop-text">{{ t('dist.drop.uploading') }}</span>
        </template>

        <template v-else-if="uploadState === 'success'">
          <span class="drop-icon">✓</span>
          <span class="drop-text">{{ t('dist.drop.success') }}</span>
          <button type="button" class="btn-reset-upload" @click.stop="resetUpload">
            {{ t('btn.choose-another') }}
          </button>
        </template>

        <template v-else-if="uploadState === 'error'">
          <span class="drop-icon">⚠</span>
          <span class="drop-text error-text">{{ uploadError }}</span>
          <button type="button" class="btn-reset-upload" @click.stop="resetUpload">
            {{ t('btn.try-again') }}
          </button>
        </template>
      </div>

      <button
        v-if="uploadState === 'selected'"
        type="button"
        class="btn-upload"
        @click="doUpload"
      >
        {{ t('btn.upload') }}
      </button>
    </div>

    <!-- ── Sub-fields, driven by field.subFields — same rendering pipeline as
         top-level fields and generic "object" sub-fields ── -->
    <FieldGroup
      :fields="visibleSubFields"
      :lang="lang"
      :modelValue="modelValue || {}"
      :fieldErrors="subFieldErrors"
      :showErrors="showErrors"
      :fieldComponent="fieldComponent"
      @update:modelValue="$emit('update:modelValue', $event)"
    />
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import FieldGroup from './FieldGroup.vue'
import ObjectField from './ObjectField.vue'
import { FileUploader } from '../../services/FileUploader.js'
import { useTranslations } from '../../composables/useTranslations.js'
import { fieldComponent as resolveFieldComponent } from '../../config/fieldComponentMap.js'
import { evaluateVisibleIf } from '../../config/fieldVisibility.js'
import { validateField } from '../../composables/useValidation.js'

// A distribution sub-field of type "object" (e.g. a structured license) is
// resolved via a direct import of ObjectField — safe here since ObjectField
// never imports DistributionForm/DistributionEditor, so no cycle.
const DIST_EXTRA = { object: ObjectField }
function fieldComponent(field) {
  return resolveFieldComponent(field, DIST_EXTRA)
}

const props = defineProps({
  field: { type: Object, required: true },
  modelValue: { type: Object, default: () => ({}) },
  lang: String,
  uploadConfig: { type: Object, default: null },
  showErrors: { type: Boolean, default: true },
  // Opaque embedding-app context (catalogId/datasetId/mode, …) - see
  // FileUploadConfig/FileUploader.setUploadHandler. Merged with this
  // distribution's own current dcat:accessURL before being handed to the
  // uploader, so a registered handler can tell a brand-new upload (POST)
  // apart from replacing an already-uploaded file (PUT) without OntoForm
  // itself knowing anything about that distinction.
  context: { type: Object, default: null }
})

const emit = defineEmits(['update:modelValue'])

const { t } = useTranslations()

const visibleSubFields = computed(() =>
  (props.field.subFields || []).filter(sf =>
    sf.visible !== false && evaluateVisibleIf(sf.visibleIf, props.modelValue)
  )
)

const subFieldErrors = computed(() => {
  const result = {}
  for (const sf of visibleSubFields.value) {
    const errors = validateField(sf, (props.modelValue || {})[sf.id], props.lang, props.modelValue)
    if (errors.length) result[sf.id] = errors
  }
  return result
})

// ── File upload state ──
const fileInput = ref(null)
const selectedFile = ref(null)
const isDragging = ref(false)
const uploadState = ref('idle') // idle | selected | uploading | success | error
const uploadError = ref('')

// Static per-profile default (config.acceptTypes), overridable per-upload
// by the embedding app via context.acceptTypes (e.g. a deployment-configured
// allow-list) - either may be omitted, meaning "any file type".
const acceptTypes = computed(() => props.context?.acceptTypes || props.uploadConfig?.acceptTypes || null)

// context.fileUploadEnabled lets the embedding app hide the widget at
// runtime (e.g. no upload backend configured for this deployment) without
// editing the static per-profile config.enabled - explicit false always
// wins, otherwise falls back to the static config.
const uploadEnabled = computed(() =>
  props.context?.fileUploadEnabled === false ? false : !!props.uploadConfig?.enabled,
)

function onFileChange(e) {
  const file = e.target.files?.[0]
  if (file) selectFile(file)
}

function onDrop(e) {
  isDragging.value = false
  if (uploadState.value === 'uploading') return
  const file = e.dataTransfer.files?.[0]
  if (file) selectFile(file)
}

function selectFile(file) {
  if (acceptTypes.value?.length) {
    const extension = `.${file.name.split('.').pop()?.toLowerCase() || ''}`
    if (!acceptTypes.value.map(ext => ext.toLowerCase()).includes(extension)) {
      uploadState.value = 'error'
      uploadError.value = `${t('dist.drop.invalid-type')} ${acceptTypes.value.join(', ')}`
      return
    }
  }
  selectedFile.value = file
  uploadState.value = 'selected'
  uploadError.value = ''
}

function resetUpload() {
  selectedFile.value = null
  uploadState.value = 'idle'
  uploadError.value = ''
  if (fileInput.value) fileInput.value.value = ''
}

async function doUpload() {
  if (!selectedFile.value) return
  uploadState.value = 'uploading'
  try {
    const uploader = new FileUploader()
    // existingAccessUrl lets a registered upload handler tell a brand-new
    // upload apart from replacing a file this distribution already points
    // to (e.g. switch POST -> PUT) without OntoForm itself needing to know
    // what that distinction means for the target backend.
    const uploadContext = { ...(props.context || {}), existingAccessUrl: props.modelValue?.['dcat:accessURL'] || null }
    const downloadUrl = await uploader.upload(selectedFile.value, props.uploadConfig, uploadContext)
    uploadState.value = 'success'
    // Write URL into downloadURL; also into accessURL if still empty
    const updated = { ...props.modelValue, 'dcat:downloadURL': downloadUrl }
    if (!updated['dcat:accessURL']) updated['dcat:accessURL'] = downloadUrl
    emit('update:modelValue', updated)
  } catch (err) {
    uploadState.value = 'error'
    uploadError.value = err.message
  }
}

function formatFileSize(bytes) {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
</script>

<style scoped>
.dist-form {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.dist-form :deep(.group-fields) {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.85rem;
}

.dist-form :deep(.field-wrapper) { margin: 0; }

/* Sub-fields that should visually span both columns (title, description,
   license, and any multiline/object/map field) */
.dist-form :deep(.field-wrapper:has(textarea)),
.dist-form :deep(.field-wrapper:has(.object-fieldset)),
.dist-form :deep(.field-wrapper:has(.map-field)) {
  grid-column: span 2;
}

@media (max-width: 600px) {
  .dist-form :deep(.group-fields) { grid-template-columns: 1fr; }
}

/* ── Upload section ── */
.upload-section {
  background: var(--color-surface-alt);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 0.85rem;
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.upload-section label {
  font-size: var(--font-size-label);
  font-weight: 500;
  color: var(--color-text-muted);
}

.hidden-input { display: none; }

.drop-zone {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  border: 2px dashed var(--color-border);
  border-radius: var(--radius-sm);
  padding: 1.2rem 1rem;
  cursor: pointer;
  transition: border-color 0.2s, background 0.2s;
  min-height: 80px;
  text-align: center;
}

.drop-zone:hover,
.drop-zone.dragging {
  border-color: var(--color-primary);
  background: var(--color-primary-bg);
}

.drop-zone.uploading {
  cursor: default;
  opacity: 0.7;
}

.drop-zone.success {
  border-color: #27ae60;
  background: #f0faf4;
  cursor: default;
}

.drop-zone.error {
  border-color: var(--color-error);
  background: #fdf0f0;
  cursor: default;
}

.drop-icon {
  font-size: 1.5rem;
  line-height: 1;
}

.drop-icon.spin {
  display: inline-block;
  animation: spin 1s linear infinite;
}

@keyframes spin { to { transform: rotate(360deg); } }

.drop-text {
  font-size: var(--font-size-label);
  color: var(--color-text-muted);
}

.drop-size {
  font-size: var(--font-size-sm);
  color: var(--color-text-subtle);
}

.drop-accept-hint {
  font-size: var(--font-size-sm);
  color: var(--color-text-subtle);
}

.error-text { color: var(--color-error); }

.btn-upload {
  align-self: flex-end;
  background: var(--color-primary);
  color: white;
  border: none;
  border-radius: var(--radius-sm);
  padding: 0.45rem 1.1rem;
  font-size: var(--font-size-base);
  font-weight: 500;
  cursor: pointer;
  transition: background 0.15s;
}
.btn-upload:hover { background: var(--color-primary-dark); }

.btn-reset-upload {
  font-size: var(--font-size-sm);
  color: var(--color-primary);
  background: none;
  border: none;
  cursor: pointer;
  text-decoration: underline;
  padding: 0;
}
</style>
