// The single source of truth for namespace prefixes the library knows by
// itself. RDFExporter, RDFImporter and the SHACL parser (rdfUtils) all use
// this table, so a prefix that one of them can write is one the others can
// read. A profile's own @prefix declarations (config.prefixes) are layered
// on top and win on a name clash.

export const WELL_KNOWN_PREFIXES = {
  rdf:         'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs:        'http://www.w3.org/2000/01/rdf-schema#',
  xsd:         'http://www.w3.org/2001/XMLSchema#',
  dct:         'http://purl.org/dc/terms/',
  dc:          'http://purl.org/dc/elements/1.1/',
  dcat:        'http://www.w3.org/ns/dcat#',
  dcatap:      'http://data.europa.eu/r5r/',
  foaf:        'http://xmlns.com/foaf/0.1/',
  skos:        'http://www.w3.org/2004/02/skos/core#',
  vcard:       'http://www.w3.org/2006/vcard/ns#',
  locn:        'http://www.w3.org/ns/locn#',
  time:        'http://www.w3.org/2006/time#',
  geo:         'http://www.opengis.net/ont/geosparql#',
  adms:        'http://www.w3.org/ns/adms#',
  prov:        'http://www.w3.org/ns/prov#',
  spdx:        'http://spdx.org/rdf/terms#',
  eli:         'http://data.europa.eu/eli/ontology#',
  odrl:        'http://www.w3.org/ns/odrl/2/',
  stat:        'http://data.europa.eu/s66#',
  dcatapatdmp: 'http://dcat-ap.at/dev/dmp/'
}

// Declared in every export, whether or not the data uses them
export const CORE_PREFIXES = ['rdf', 'rdfs', 'xsd', 'dct', 'dcat', 'foaf', 'skos', 'vcard', 'geo', 'locn', 'dcatapatdmp']
