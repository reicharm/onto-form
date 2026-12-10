/**
 * Shape constraints for export
 *
 * Extracts, per SHACL shape, what each property's value has to be -
 * sh:nodeKind, sh:datatype (also from sh:or alternatives), sh:class and
 * sh:node - so RDFExporter writes every value the way the same shapes file
 * will later validate it (e.g. on the server): an IRI where sh:nodeKind
 * sh:IRI is required (an e-mail becomes mailto:…), a typed literal where a
 * sh:datatype is given.
 *
 * Result (plain JSON, so it can live in the resolved form config):
 *   {
 *     shapes: {
 *       <shape id>: {
 *         targetClasses: [<class IRI>, …],
 *         props: { <compact path>: { nodeKind, datatypes, classes, nodes } }
 *       }
 *     }
 *   }
 * nodeKind is the local name ('IRI', 'Literal', 'BlankNodeOrIRI', …) or null;
 * datatypes and classes are compact IRIs (xsd:date, vcard:Kind, …); nodes
 * are shape ids (sh:node / the older sh:shape) to look a nested node's
 * properties up in. A referenced shape's own value constraints (e.g. DCAT-AP's
 * DateOrDateTimeDataType_Shape: sh:or of xsd:date / xsd:dateTime / …) are
 * merged into the property, and a shape's sh:node "parents" are followed by
 * propsForNode, so DCAT-AP-style reusable shapes work too.
 */

import { parseTTLToStore, compactIRI } from './rdfUtils.js'

const SH  = 'http://www.w3.org/ns/shacl#'
const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'

export async function extractShapeConstraints(ttlContent) {
  const { store, prefixes } = await parseTTLToStore(ttlContent)
  const compact = (iri) => compactIRI(iri, prefixes)
  const objects = (triples, pred) => triples.filter(t => t.p === pred).map(t => t.o)

  function listItems(head) {
    const items = []
    let node = head
    for (let guard = 0; node && node.value !== `${RDF}nil` && guard < 100; guard++) {
      const triples = store.get(node.value) || []
      const first = triples.find(t => t.p === `${RDF}first`)?.o
      if (first) items.push(first)
      node = triples.find(t => t.p === `${RDF}rest`)?.o
    }
    return items
  }

  function propertyConstraint(node) {
    const triples = store.get(node) || []
    const path = triples.find(t => t.p === `${SH}path`)?.o
    if (!path || path.termType !== 'NamedNode') return null // only simple paths

    const c = { nodeKind: null, datatypes: [], classes: [], nodes: [] }
    takeValueConstraints(triples, c)
    for (const o of [...objects(triples, `${SH}node`), ...objects(triples, `${SH}shape`)]) c.nodes.push(o.value)
    return { path: compact(path.value), c }
  }

  // sh:nodeKind / sh:datatype / sh:class on a node, and the same inside its
  // sh:or alternatives ( [ sh:datatype xsd:date ] [ sh:datatype xsd:dateTime ] ).
  function takeValueConstraints(triples, c) {
    const take = (ts) => {
      const nk = ts.find(t => t.p === `${SH}nodeKind`)?.o.value
      if (nk && !c.nodeKind) c.nodeKind = nk.slice(SH.length)
      for (const o of objects(ts, `${SH}datatype`)) c.datatypes.push(compact(o.value))
      for (const o of objects(ts, `${SH}class`)) c.classes.push(compact(o.value))
    }
    take(triples)
    for (const list of objects(triples, `${SH}or`)) {
      for (const alt of listItems(list)) {
        if (alt.termType === 'BlankNode') take(store.get(alt.value) || [])
      }
    }
    return c
  }

  const shapes = {}
  for (const [subject, triples] of store.entries()) {
    const propNodes = objects(triples, `${SH}property`)
    const isNodeShape = triples.some(t => t.p === `${RDF}type` && t.o.value === `${SH}NodeShape`)
    if (!propNodes.length && !isNodeShape) continue
    const props = {}
    for (const p of propNodes) {
      const pc = propertyConstraint(p.value)
      if (!pc) continue
      const prev = props[pc.path]
      props[pc.path] = prev ? mergeConstraint(prev, pc.c) : pc.c
    }
    shapes[subject] = {
      targetClasses: objects(triples, `${SH}targetClass`).map(o => compact(o.value)),
      props,
      // The node's own value constraints (a reusable "value shape").
      value: takeValueConstraints(triples, { nodeKind: null, datatypes: [], classes: [], nodes: [] }),
      // Node-level sh:node: shapes this one also has to conform to.
      extends: objects(triples, `${SH}node`).map(o => o.value),
    }
  }

  // Fold a referenced shape's value constraints into the property that
  // references it (sh:node dcatap:DateOrDateTimeDataType_Shape -> datatypes).
  for (const shape of Object.values(shapes)) {
    for (const [path, c] of Object.entries(shape.props)) {
      let merged = c
      for (const id of c.nodes) {
        const v = shapes[id]?.value
        if (v) merged = mergeConstraint(merged, { ...v, nodes: [] })
      }
      shape.props[path] = merged
    }
  }
  return { shapes }
}

function mergeConstraint(a, b) {
  const uniq = (xs) => [...new Set(xs)]
  return {
    nodeKind: a.nodeKind || b.nodeKind,
    datatypes: uniq([...a.datatypes, ...b.datatypes]),
    classes: uniq([...a.classes, ...b.classes]),
    nodes: uniq([...a.nodes, ...b.nodes]),
  }
}

/**
 * The merged property constraints for a node that is an instance of any of
 * `classes` and/or must conform to any of `shapeIds` (from sh:node).
 */
export function propsForNode(constraints, { classes = [], shapeIds = [] } = {}) {
  const shapes = constraints?.shapes || {}
  const ids = new Set(Object.entries(shapes)
    .filter(([id, shape]) => shapeIds.includes(id) || shape.targetClasses.some(cls => classes.includes(cls)))
    .map(([id]) => id))
  // …plus the shapes those extend (node-level sh:node), transitively.
  const queue = [...ids]
  while (queue.length) {
    for (const parent of shapes[queue.pop()]?.extends || []) {
      if (shapes[parent] && !ids.has(parent)) { ids.add(parent); queue.push(parent) }
    }
  }
  const props = {}
  for (const id of ids) {
    for (const [path, c] of Object.entries(shapes[id].props)) {
      props[path] = props[path] ? mergeConstraint(props[path], c) : c
    }
  }
  return props
}
