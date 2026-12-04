<template>
  <div class="field">
    <label :for="field.id" :class="{ required: field.required || field.requiredIf }">
      {{ label }}
    </label>
    <input
      :id="field.id"
      type="number"
      :min="min"
      :step="step"
      :value="modelValue ?? ''"
      :placeholder="placeholder"
      @input="onInput"
    />
    <span v-if="field.hint?.[lang]" class="hint">{{ field.hint[lang] }}</span>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { isIntegerDatatype, isNonNegativeDatatype } from '../../services/numericDatatypes.js'

const props = defineProps({
  field: Object,
  lang: String,
  modelValue: [String, Number]
})
const emit = defineEmits(['update:modelValue'])

const label = computed(() => props.field.label?.[props.lang] || props.field.label?.en || props.field.id)
const placeholder = computed(() => props.field.placeholder?.[props.lang] || props.field.placeholder?.en || '')

const min = computed(() => isNonNegativeDatatype(props.field.datatype) ? 0 : undefined)
const step = computed(() => isIntegerDatatype(props.field.datatype) ? 1 : 'any')

function onInput(event) {
  const raw = event.target.value
  if (raw === '') { emit('update:modelValue', ''); return }
  const num = step.value === 1 ? parseInt(raw, 10) : parseFloat(raw)
  emit('update:modelValue', Number.isNaN(num) ? raw : num)
}
</script>

<style scoped>
.field { display: flex; flex-direction: column; gap: 0.3rem; }
label { font-size: var(--font-size-label); font-weight: 500; color: var(--color-text-muted); }
label.required::after { content: ' *'; color: var(--color-error); }

input {
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  font-size: var(--font-size-base);
  transition: border-color 0.2s;
}
input:focus { outline: none; border-color: var(--color-primary); box-shadow: var(--focus-ring); }

.hint { font-size: var(--font-size-sm); color: var(--color-text-subtle); }
</style>
