import { SHACLParser } from './SHACLParser.js'
import { VocabularyLoader } from './VocabularyLoader.js'
import { assetUrl } from '../config/ontoFormConfig.js'
import { compactIRI } from './rdfUtils.js'
import { extractShapeConstraints } from './ShapeConstraints.js'

export class BaseConfigResolver {
  async resolveFields(standard, uiConfig, { translations = {} } = {}) {
    const shaclContent = await this.loadSHACL(uiConfig.shaclSource || standard)
    const parser = new SHACLParser()
    const shapes = await parser.parse(shaclContent)

    const rootClass = uiConfig.rootClass
    const allFields = {}
    for (const shape of Object.values(shapes)) {
      if (shape.embedded) continue
      // A NodeShape without sh:targetClass can't be matched against rootClass
      // and was never meant to contribute top-level fields directly — it's
      // either an embedded shape (handled via `embedded` above) or a
      // SHACL-logic-only helper shape (e.g. sh:or/sh:not compositions for
      // conditional mandatory fields). Merging its fields anyway would
      // silently clobber the real field definition with a stub (same
      // property id, but missing label/hint/type derived from the shape
      // that actually targets the class).
      if (!shape.targetClass) continue
      if (rootClass && compactIRI(shape.targetClass) !== rootClass) continue
      Object.assign(allFields, shape.fields)
    }

    const mergedFields = { ...allFields }
    const uiFields = uiConfig.fields || {}
    for (const [id, uiField] of Object.entries(uiFields)) {
      const basePath = uiField.path && (uiField.path.includes('://') ? compactIRI(uiField.path, parser.prefixes) : uiField.path)
      if (mergedFields[id]) {
        mergedFields[id] = {
          ...mergedFields[id],
          ...uiField,
          label: { ...mergedFields[id].label, ...(uiField.label || {}) },
          hint: { ...mergedFields[id].hint, ...(uiField.hint || {}) }
        }
      } else if (basePath && basePath !== id && allFields[basePath]) {
        // A further field for a property that is already in the shapes (see
        // config/fieldPaths.js): it takes the shape's definition of that
        // property (type, cardinality, datatype, ...) and the UI config's own
        // id, label and options. Never "required" by inheritance — a sh:minCount
        // applies to the property as a whole, not to each of its fields.
        const base = allFields[basePath]
        mergedFields[id] = {
          ...base,
          required: false,
          ...uiField,
          id,
          label: { ...base.label, ...(uiField.label || {}) },
          hint: { ...base.hint, ...(uiField.hint || {}) }
        }
      } else {
        mergedFields[id] = { id, type: 'text', visible: true, order: 999, ...uiField }
      }
    }

    // Apply translation overrides for field strings
    for (const [lang, map] of Object.entries(translations)) {
      for (const [id, field] of Object.entries(mergedFields)) {
        for (const prop of ['label', 'hint', 'placeholder']) {
          const val = map[`${standard}.field.${id}.${prop}`] ?? map[`field.${id}.${prop}`]
          if (val != null) field[prop] = { ...(field[prop] || {}), [lang]: val }
        }
      }
    }

    const vocabWarnings = await this.resolveVocabularies(mergedFields)
    // Per-class property constraints from the same shapes, so the exporter
    // writes values the way this shapes file validates them.
    const shapeConstraints = await extractShapeConstraints(shaclContent)
    return { mergedFields, vocabWarnings, prefixes: parser.prefixes, shapeConstraints }
  }

  async resolveVocabularies(fields) {
    const loader = new VocabularyLoader()
    const warnings = []
    const pending = []

    const queue = (id, field) => {
      if (field.optionsSource) {
        pending.push(
          loader.load(
            assetUrl(field.optionsSource),
            field.optionsSourceFallback ? assetUrl(field.optionsSourceFallback) : undefined,
          )
            .then(options => { field.options = [...options, ...(field.options || [])] })
            .catch(err => {
              console.warn(`[VocabularyLoader] ${id}: ${err.message}`)
              warnings.push({ field: id, message: err.message })
            })
        )
      }
      // Sub-fields (object / distribution-editor) support optionsSource the
      // same way top-level fields do.
      for (const sf of field.subFields || []) {
        queue(`${id}.${sf.id}`, sf)
      }
    }

    for (const [id, field] of Object.entries(fields)) {
      queue(id, field)
    }

    await Promise.all(pending)
    return warnings
  }

  async loadSHACL(standard) {
    const response = await fetch(assetUrl(`shacl/${standard}.ttl`))
    if (!response.ok) throw new Error(`Failed to load SHACL for ${standard}`)
    return response.text()
  }
}
