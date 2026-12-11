# Technische Dokumentation – OntoForm

## Architektur

```
App.vue
├── StandardSelector.vue        Standardauswahl (DCAT-AP.at / GeoDCAT / DCAT-AP 3.0)
├── MetadataForm.vue            Formular (Wizard- und Einzel-Seiten-Modus)
│   ├── fields/FieldGroup.vue    Rendert eine Feldliste — von MetadataForm UND rekursiv von ObjectField/DistributionForm genutzt
│   │   ├── fields/TextField.vue
│   │   ├── fields/TextareaField.vue
│   │   ├── fields/LangStringField.vue
│   │   ├── fields/SelectField.vue
│   │   ├── fields/MultiSelectField.vue
│   │   ├── fields/DateField.vue
│   │   ├── fields/URIField.vue
│   │   ├── fields/ObjectField.vue          subFields → FieldGroup.vue (rekursiv, self-nesting)
│   │   ├── fields/RepeatableField.vue
│   │   └── fields/DistributionEditor.vue   Distributions-Liste (Inline- und Modal-Modus)
│   │       └── fields/DistributionForm.vue Einzelne Distribution, subFields → FieldGroup.vue
│   └── config/fieldComponentMap.js  Feldtyp → Komponente, gemeinsam genutzt von MetadataForm/ObjectField/DistributionForm
├── DistributionModal.vue       Modal-Overlay für Distribution-Bearbeitung
├── ExportPanel.vue             Export-Dialog (JSON-LD / Turtle / RDF/XML)
├── ImportPanel.vue             Import-Dialog (JSON-LD / Turtle / RDF/XML)
├── OntoViewer.vue              Leseansicht (SHACL-getrieben, tabbedView-Config)
│   ├── SectionView.vue         Einfacher Abschnitt mit Feldliste
│   ├── TabsView.vue            Tab-Gruppe mit optionalen Unter-Abschnitten pro Tab
│   └── FieldGroupView.vue      Rendert <dl>-Grid; wählt View-Komponente nach Feldtyp
│       ├── fields/TextView.vue
│       ├── fields/DateView.vue
│       ├── fields/URIView.vue
│       ├── fields/SelectView.vue
│       ├── fields/MultiSelectView.vue
│       ├── fields/LangStringView.vue
│       ├── fields/ObjectView.vue
│       ├── fields/DistributionView.vue
│       ├── fields/MapView.vue
│       └── fields/LinkButtonView.vue  (viewAs: "button")
└── services/
    ├── BaseConfigResolver.js   Gemeinsame Basis: loadSHACL, resolveFields, resolveVocabularies
    ├── FormConfigResolver.js   Erweitert BaseConfigResolver für Formular-Konfiguration
    ├── ViewConfigResolver.js   Erweitert BaseConfigResolver für Viewer-Konfiguration (ui-view-config)
    ├── SHACLParser.js          Parst SHACL-Shapes aus Turtle
    ├── RDFExporter.js          Erzeugt JSON-LD / Turtle aus Formulardaten
    ├── RDFImporter.js          Importiert JSON-LD / Turtle / RDF/XML in Formulardaten
    └── VocabularyLoader.js     Lädt und normalisiert externe Vokabulare
```

Ergänzende Module:

```
src/config/
├── fieldComputes.js            Benannte Compute-Funktionen für automatische Feldwerte
├── fieldValidators.js          Benannte Validatoren (isURI, isEmail, …)
├── fieldTransforms.js          Benannte Transforms (display ↔ encode, z.B. uriSuffix)
├── fieldVisibility.js          Benannte Visibility- und RequiredIf-Funktionen
├── fieldComponentMap.js        Feldtyp → Vue-Komponente (Top-Level- und Unterfelder)
├── fieldDefaults.js            Leerwert je Feldtyp (App.vue-Formular-Init und DistributionEditor-Neuanlage)
└── idGenerators.js             Benannte ID-Generatoren (uuid, slugDate, nanoid)
src/composables/
└── useValidation.js            Formular- und Einzelfeld-Validierung
src/styles/
├── theme.css                   CSS Design-Tokens (Farben, Radien, Schriftgrößen)
└── base.css                    Globaler Reset und Body-Basis
public/
├── config/
│   ├── ui-config.dcat-ap-at.json
│   ├── ui-config.dcat-ap-3.json
│   ├── ui-config.geodcat.json
│   └── ui-view-config.dcat-ap-at.json  (Viewer-Tabs-Konfiguration)
├── shacl/                      SHACL-Shapes als Turtle-Dateien
└── vocabularies/               Lokale Vokabular-JSON-Dateien (Fallback)
```

---

## Komponenten

### App.vue

Wurzelkomponente. Verwaltet:

- `selectedStandard` – aktiver Standard
- `lang` – Anzeigesprache (`de` / `en`)
- `wizardMode` – Wizard (`true`) oder Einzel-Seite (`false`); Standard: `true`
- `distributionMode` – aktiver Bearbeitungsmodus für Distributionen (`"modal"` oder `"inline"`); initialisiert aus dem `distributionMode`-Feld des Config-Feldes `dcat:distribution`
- `formData` – reaktives Datenobjekt für alle Felder
- `showExport` / `showImport` – Steuerung der Overlays

Computed:

- `hasDistributionEditor` – `true`, wenn der aktive Standard ein Feld vom Typ `distribution-editor` enthält; steuert die Sichtbarkeit des Modus-Umschalters im Header

Methoden:

- `toggleDistributionMode()` – wechselt `distributionMode` zwischen `"inline"` und `"modal"` und schreibt den neuen Wert in `formConfig.fields['dcat:distribution'].distributionMode`

Beim Standardwechsel wird `FormConfigResolver.resolve(standard)` aufgerufen, danach `buildDefaultFormData`. `defaultValue`, `compute` und `generate` setzt `MetadataForm` selbst (`src/config/fieldAutoFill.js`, Watcher auf Config, `modelValue` und Sprache) — für alle Felder der Konfiguration, auch versteckte und `readonly`-Felder.

`buildDefaultFormData` initialisiert **alle** Feldtypen auf leere Werte (inkl. `date`, `text`, `uri`, `select`).

#### Fehler- und Warnungsanzeige

`App.vue` zeigt zwei unabhängige, nicht-blockierende Hinweis-Banner oberhalb des Formulars:

- **`appError`** (rot, `role="alert"`): wird gesetzt, wenn `FormConfigResolver.resolve(standard)` in `loadFormConfig()` einen Fehler wirft (z. B. SHACL- oder UI-Config-Datei nicht erreichbar/parsbar). Enthält einen „Erneut versuchen"-Button, der `loadFormConfig(selectedStandard)` erneut aufruft. Zusätzlich fängt `onErrorCaptured` unbehandelte Fehler aus Kindkomponenten ab und zeigt sie über dasselbe Banner an, statt die App abstürzen zu lassen.
- **`vocabWarnings`** (blau, `role="status"`): zeigt die Anzahl der Vokabulare, die beim Auflösen der Konfiguration nicht geladen werden konnten (`config.vocabWarnings`, siehe [`VocabularyLoader.js`](#vocabularyloaderjs)). Die betroffenen Felder bleiben nutzbar, zeigen aber keine externen Optionen an.

Beide Banner sind rein informativ; `vocabWarnings` blockiert das Formular nicht, `appError` verhindert lediglich das Rendern von `MetadataForm`, solange `formConfig` `null` ist.

#### Datensatz-/Katalog-Auswahl (`entityType`)

Neben dem Standard-Selector zeigt der Header einen zweiten `StandardSelector` für `entityType` (`"dataset"` | `"catalogue"`, Standard: `"dataset"`):

- `effectiveStandard` (computed) liefert den tatsächlich zu ladenden Standard: bei `entityType === 'catalogue'` immer die feste Konstante `'dcat-ap-at-catalogue'`, sonst `selectedStandard`. `loadFormConfig` reagiert per Watcher auf `effectiveStandard`, nicht direkt auf `selectedStandard`.
- Der Standard-Selector (`standards`-Prop) wird ausgeblendet, solange `entityType === 'catalogue'` ist, da die Katalog-Konfiguration aktuell standard-unabhängig fest verdrahtet ist (`ui-config.dcat-ap-at-catalogue.json`, siehe [configuration.md](./configuration.md#shaclsource)).
- Beim Zurückschalten auf `entityType = 'dataset'` wird wieder der zuletzt gewählte `selectedStandard` geladen (Wert bleibt während der Katalog-Bearbeitung erhalten, wird aber nicht aktiv verwendet).
- `ExportPanel` erhält zusätzlich die `rootClass`-Prop aus `formConfig.rootClass`, damit Export/Vorschau für `dcat:Catalog` auch tatsächlich `@type: "dcat:Catalog"` statt des Default `dcat:Dataset` ausgeben (vorher ein Bug: `RDFExporter`-Methoden wurden ohne `rootClass`-Argument aufgerufen).

### MetadataForm.vue

Props: `config`, `lang`, `modelValue`, `wizard`

**Wizard-Modus** (`wizard: true`):
- Schrittanzeige (`step-indicator`) zeigt Gruppen + Abschluss-Schritt
- `currentStep` steuert die angezeigte Gruppe
- `nextStep()` prüft per-Schritt-Validierung; `showStepErrors` aktiviert Fehleranzeige nur bei Versuch weiterzugehen
- Übersicht (letzter Schritt): alle Gruppen als read-only-Karten, „Bearbeiten/Edit" springt direkt zum jeweiligen Schritt, Export-Button

**Einzel-Seiten-Modus** (`wizard: false`):
- Alle Gruppen werden sequenziell gerendert
- Export-Button am Ende

`multiselect`-Felder werden **nie** in `RepeatableField` eingebettet, auch wenn `field.multiple === true`.

### ImportPanel.vue

Overlay-Komponente für den Import. Drei Tabs: JSON-LD, Turtle und RDF/XML.

- Datei-Upload via `<input type="file">` oder direktes Einfügen von Text
- Ruft `RDFImporter.fromJSONLD()`, `RDFImporter.fromTurtle()` oder `RDFImporter.fromRDFXML()` auf
- Emittiert `import`-Event mit dem geparsten Datenobjekt an `App.vue`
- Importierte Werte werden mit `formData` gemergt (bestehende Werte bleiben erhalten)

### ExportPanel.vue

Zeigt JSON-LD, Turtle und RDF/XML aus `RDFExporter` an; Copy-to-Clipboard und Download.

---

## Services

### BaseConfigResolver.js

Gemeinsame Basisklasse für `FormConfigResolver` und `ViewConfigResolver`. Stellt bereit:

- `loadSHACL(standard, shaclSource?)` — lädt und parst die SHACL-Shape-Datei
- `resolveFields(standard, uiConfig, { translations })` — mergt SHACL-Felder mit UI-Config-Feldern, wendet Übersetzungen an, gibt `{ mergedFields, vocabWarnings, prefixes }` zurück (`prefixes` sind die `@prefix`-Deklarationen des geladenen SHACL-Dokuments selbst, von `SHACLParser` erfasst — werden u. a. von `RDFExporter` benötigt, um Namespaces korrekt zu deklarieren)
- `resolveVocabularies(fields)` — lädt alle `optionsSource`-Vokabulare parallel via `VocabularyLoader`

### FormConfigResolver.js

```js
const resolver = new FormConfigResolver()
const config = await resolver.resolve('dcat-ap-at')
```

Ablauf:
1. SHACL-Shape und UI-Config parallel laden
2. `SHACLParser` parst die Shapes
3. SHACL-Felder und UI-Config-Felder werden gemergt (UI überschreibt bei Konflikten, Labels/Hints werden gemergt)
4. Gruppen filtern: Felder ohne Konfiguration oder mit `visible: false` werden entfernt
5. `resolveVocabularies()` lädt alle `optionsSource`-Vokabulare parallel via `VocabularyLoader`

### VocabularyLoader.js

```js
const loader = new VocabularyLoader()
const options = await loader.load(primaryUrl, fallbackUrl)
```

- Ergebnis wird intern gecacht (Map, key = URL)
- Bei Fehler der primären Quelle: automatischer Retry mit `fallbackUrl`
- Normalisiert vier Antwortformate:

| Format | Erkennungsmerkmal |
|---|---|
| Nativ | Array mit `{value, label}` |
| SKOS-lite | Array mit `{uri, prefLabel}` |
| JSON-LD | Objekt mit `@graph` |
| SPARQL JSON | Objekt mit `results.bindings` |

Rückgabe immer: `[{value: string, label: {de?, en?, ...}}]`

### RDFImporter.js

Wandelt JSON-LD, Turtle oder RDF/XML in ein `formData`-Objekt um — spiegelbildlich zum [`RDFExporter`](#rdfexporterjs): Jedes Format wird zunächst in dasselbe **formatneutrale Zwischenmodell** (Literal / IRI / Blank Node mit Properties) geparst; danach erzeugt **eine einzige rekursive, von der Feldkonfiguration gesteuerte Funktion** (`_toFormValue` / `_nodeToObject`) die Formulardaten. Top-Level-Felder und Unterobjekte beliebiger Tiefe laufen so durch denselben Code — `subFields` werden auf jeder Ebene ausgewertet, es gibt keine hartcodierte Distributions-Feldliste mehr (nur ein Fallback für handgebaute Configs ganz ohne `subFields`).

Typ-bewusstes Deserialisieren (identisch für alle drei Formate, Top-Level und Unterfelder):

- `langstring` → Sprachmap `{de: "...", en: "..."}` bzw. bei `multiple` Array von `{value, lang}`
- `multiselect` → Array von URIs
- `object` → Unterfeld-Map (inkl. `rdf:type`), rekursiv für verschachtelte Objekte
- `distribution-editor` → Array solcher Maps; eine Distribution wird nur übernommen, wenn sie `dcat:accessURL` oder `dcat:downloadURL` hat
- `number` → JS-`Number` (`0` bleibt erhalten); nicht parsebarer Text bleibt Text, damit die Validierung ihn anzeigen kann
- `date` → auf Datum gekürzt (ISO 8601 ohne Zeit)
- mehrwertige Felder → Arrays mit **allen** Werten

**Prefixe:** Predicates und Typen werden gegen `config.prefixes` (die `@prefix`-Deklarationen des geladenen SHACL-Dokuments, siehe `BaseConfigResolver`) kompaktiert, danach gegen die eingebaute Tabelle — so werden auch Felder eigener Profil-Namespaces (z. B. DZG: `dzg:`, `dcatat:`, `erh:`) erkannt. Bei JSON-LD werden zusätzlich die Aliase aus dem `@context` der Datei aufgelöst (`dcterms:title` → `dct:title`).

**JSON-LD** (`fromJSONLD(text, config)`): Löst `@graph` auf (Wurzelknoten per `rootClass`) und inlined `@id`-Referenzen auf Knoten im Graph (zyklussicher); sowohl Sprachmaps (`{de, en}`) als auch `{@value, @language}`-Objekte werden gelesen.

**Turtle** (`fromTurtle(text, config)`): Normalisiert SPARQL-`PREFIX`-Deklarationen zu `@prefix` (n3.js-Kompatibilität), parst via n3.js; Blank Nodes und benannte Knoten werden lazy und zyklussicher aufgelöst.

**RDF/XML** (`fromRDFXML(text, config)`): Parst via nativen `DOMParser` (Browser) bzw. jsdom (Tests); das Wurzelelement wird über `config.rootClass` gefunden. `rdf:about` → `dct:identifier` (nicht doppelt, wenn der Export den Identifier zusätzlich als Literal geschrieben hat), `xml:lang` → Sprachkennzeichen, `rdf:resource` → URI-Werte, `rdf:datatype` wird gelesen, typisierte Elemente (`<dct:PeriodOfTime>`) und `rdf:parseType="Resource"` ergeben verschachtelte Objekte.

Ungültige Werte (scheitern am Validator) werden **stillschweigend verworfen** — auch in Unterfeldern. Das Feld zeigt dann einen Validierungsfehler in der Formularoberfläche.

### RDFExporter.js

Wandelt `formData` in JSON-LD, Turtle oder RDF/XML um. Unterstützt alle Feldtypen.

`toJSONLD`/`toTurtle`/`toRDFXML` akzeptieren als zweites Argument entweder die aufgelöste Config (`toTurtle(formData, formConfig)` — `rootClass`, `prefixes` und `fields` werden daraus gelesen; so ist es für Host-Anwendungen dokumentiert) oder positionell `(formData, standard, rootClass, prefixes, fields)` (so ruft `ExportPanel` auf). Ohne `fields`/`prefixes` fehlen die Zahlen-Typisierung bzw. die Namespace-Deklarationen eigener Profile. Die beiden zusätzlichen Parameter:

- `prefixes` — die `@prefix`-Deklarationen des geladenen SHACL-Dokuments (aus `formConfig.prefixes`, siehe `BaseConfigResolver`/`SHACLParser` oben); werden über die generischen Default-Namespaces gelegt (Dokument-Präfixe gewinnen bei Namenskollision), damit z. B. DZGs `dzg:`/`dcatat:`-Namespaces korrekt deklariert werden, statt in jedem Format hartcodiert gepflegt zu werden müssen.
- `fields` — die aufgelöste Feldkonfiguration (`formConfig.fields`), genutzt um numerische Werte (`field.type === "number"`) mit ihrem exakten `field.datatype` zu typisieren — top-level und in Unterfeldern von `object`/`distribution-editor`-Feldern (z. B. `dcat:byteSize` innerhalb einer Distribution).

Intern wird `formData` einmal **rekursiv** in ein formatneutrales Zwischenmodell (Literal / IRI / Blank Node mit Properties) überführt; JSON-LD, Turtle und RDF/XML sind nur noch dünne Serialisierer darüber. Top-Level-Felder und Unterobjekte beliebiger Tiefe laufen durch denselben Code — mehrwertige Unterfelder werden als einzelne Werte ausgegeben, `langstring`-Unterfelder als sprachgetaggte Literale, verschachtelte `object`-Unterfelder als verschachtelte Blank Nodes, und der gültige Wert `0` geht nicht verloren (die Lookup-Kette über `field.subFields` liefert auf jeder Ebene den numerischen Datentyp). Unterobjekte ohne einen einzigen befüllten Wert werden komplett weggelassen.

Weitere Details:

- Sub-Objekte mit `rdf:type` (z. B. `dct:PeriodOfTime`): werden als typisierte Blank Nodes ausgegeben (`a dct:PeriodOfTime` in Turtle, `<dct:PeriodOfTime>` in RDF/XML, `@type` in JSON-LD)
- Datumswerte in Sub-Objekten erhalten `^^xsd:date`-Typisierung in Turtle und RDF/XML
- `dct:identifier` wird — zusätzlich zur Verwendung als Subject-IRI/`rdf:about` — in allen drei Formaten auch als eigene literale Property ausgegeben, immer als Literal, nie als Ressourcenverweis (auch wenn der Wert wie eine URI aussieht)

---

## Field Transforms

`src/config/fieldTransforms.js` trennt Anzeigewert und gespeicherten Wert:

```
Gespeichert: "https://data.gv.at/dataset/my-id"
                       ▼ display()
Angezeigt:   "my-id"
                       ▼ encode()
Gespeichert: "https://data.gv.at/dataset/my-id"
```

`MetadataForm.vue` wendet `display()` an bevor der Wert an das Feld-Komponent übergeben wird, und `encode()` bevor der neue Wert in `formData` geschrieben wird. Die Feld-Komponenten selbst wissen nichts von Transforms.

Neue Transforms: Eintrag in `fieldTransforms.js` als `{ display(stored, opts), encode(display, opts, stored) }`, Referenz per Name in der UI-Config.

---

## ID-Generatoren

`src/config/idGenerators.js` exportiert:

- `idGenerators`: benannte Generatorfunktionen `(opts?) => string | Promise<string>`
- `generateId(name, opts)` → `Promise<string | null>`: ruft einen benannten Generator auf
- `applyGenerates(config, formData)` → `Promise<formData>`: füllt alle `generate`-Felder mit leeren Werten — visibilitätsunabhängig (auch versteckte Felder), idempotent; gibt dieselbe Referenz zurück, wenn sich nichts geändert hat

`applyGenerates` wird intern von `applyComputes` aufgerufen (eine Funktion, die beide Mechanismen abarbeitet). Sichtbare `generate`-Felder füllen die Feld-Komponenten (`TextField`/`URIField`) weiterhin bereits beim Mount für die UI; **alle** Felder — auch versteckte (`"visible": false`), die nie gerendert werden — sind spätestens beim Export gefüllt, weil `MetadataForm.handleExport()` `applyComputes` vor dem `export`-Event aufruft.

Signatur eines Generators:

```js
export const idGenerators = {
  meinGenerator: async (opts) => {
    // opts = field.generateOptions aus der UI-Config
    const id = await fetch('...')
    return opts?.prefix ? opts.prefix + id : id
  }
}
```

Die Rückgabe ist immer der **gespeicherte Wert** (also ggf. inkl. Prefix). Wenn `transform: uriSuffix` konfiguriert ist, zeigt das Eingabefeld nur den Suffix — die Kombination aus Generator und Transform funktioniert nahtlos.

---

## Bedingte Feldsichtbarkeit und bedingte Pflichtfelder

`src/config/fieldVisibility.js` exportiert:

- `fieldVisibilityFns`: benannte Funktionen `(formData) => boolean`
- `evaluateVisibleIf(fnName, formData)`: wertet eine Funktion aus; gibt `true` bei unbekanntem Namen
- `evaluateRequiredIf(fnName, formData)`: wertet dieselben Funktionen aus; gibt `false` bei unbekanntem Namen

`MetadataForm.vue` ruft `evaluateVisibleIf` in `groupFields()` auf — bei jedem Render reaktiv. `useValidation.js` ruft `evaluateRequiredIf` in `validateField()` auf.

```js
// fieldVisibility.js
ifHVDLegislation: (formData) =>
  formData?.['dcatap:applicableLegislation'] === 'http://data.europa.eu/eli/reg_impl/2023/138/oj'
```

```json
// ui-config
"dcatap:hvdCategory": {
  "visibleIf": "ifHVDLegislation",
  "requiredIf": "ifHVDLegislation"
}
```

Neue Funktion: Eintrag in `fieldVisibilityFns` — kein weiterer Code notwendig. Die Funktion steht automatisch für `visibleIf` und `requiredIf` zur Verfügung.

---

## Theming

`src/styles/theme.css` definiert alle Design-Token als CSS Custom Properties auf `:root`:

```css
:root {
  --color-primary:   #2878a8;   /* data.gv.at Blau */
  --color-error:     #c0392b;
  --color-border:    #dde4ea;
  --radius-sm:       4px;
  --font-size-base:  0.95rem;
  /* … */
}
```

Alle Komponenten verwenden ausschließlich diese Variablen — keine hardcodierten Farben oder Größen. Um das gesamte Theme anzupassen, genügt es, Werte in `theme.css` zu ändern.

`src/styles/base.css` enthält globalen Box-Sizing-Reset und Body-Basis — **nur für die eigenständige Demo-App** (importiert in `main.js`). `theme.css` wird zusätzlich direkt in `src/index.js` importiert, damit die `:root`-Variablendefinitionen auch im Bibliotheks-Build (`onto-form.css`) enthalten sind; `base.css` wird dort bewusst **nicht** importiert, da sein globaler `body`/`*`-Reset in einer Host-Anwendung deren eigene Seite verändern würde. `App.vue`s eigener globaler `<style>`-Block (Reset + `body`-Regel für die Demo-Seite) ist aus demselben Grund über `src/config/builtinStandards.js` vom Export-Graph des Library-Entry-Points (`src/index.js`) entkoppelt — `BUILTIN_STANDARDS` wird aus diesem eigenständigen Modul re-exportiert, nicht aus `App.vue`, damit ein Import von `BUILTIN_STANDARDS` nicht transitiv `App.vue`s CSS in `onto-form.css` mit hineinzieht.

---

### SHACLParser.js

Parst Turtle-SHACL-Shapes (via n3.js) und extrahiert Felddefinitionen:

- `sh:datatype` → Feldtyp-Mapping (XSD → intern). Numerische XSD-Datentypen (`xsd:integer`, `xsd:decimal`, `xsd:nonNegativeInteger`, `xsd:double`, …) werden auf `type: "number"` gemappt; das Feld behält zusätzlich seinen exakten, kompaktierten XSD-Datentyp in `field.datatype` (z. B. `"xsd:nonNegativeInteger"`), den `NumberField.vue` (für `min`/`step`), `useValidation.js` (für die Nicht-negativ-/Ganzzahl-Prüfung) und `RDFExporter.js` (für die korrekte Literal-Typisierung beim Export) auswerten (siehe `src/services/numericDatatypes.js`).
- `sh:minCount 1` → `required: true`
- `sh:maxCount 1` → `multiple: false`; `sh:maxCount` > 1 oder **fehlendes** `sh:maxCount` (= unbegrenzt) → `multiple: true`. Felder ohne explizite Kardinalitätsangabe sind daher standardmäßig wiederholbar (z. B. `dct:title`, `dct:description` in allen eingebauten Standards) und laufen über `RepeatableField`; UI-Config kann dies per `"multiple": false` überschreiben.
- `sh:message` → Fehlermeldungen

Die Kompaktierung von IRIs zu Präfix-Form (z. B. `http://purl.org/dc/terms/title` → `dct:title`) bevorzugt die `@prefix`-Deklarationen des jeweils geladenen SHACL-Dokuments selbst (von n3.js beim Parsen mitgeliefert) vor der hartcodierten Tabelle in `rdfUtils.js` — wichtig für Profile mit eigenen Namespaces (z. B. DZG: `dzg:`, `dcatat:`, `erh:`, `restype:`), deren Felder sonst ihren Präfix verlieren würden.

#### `pv:mappingLink`

Eigenschafts-Shapes können `pv:mappingLink <weitere NodeShape>` referenzieren, um ein eingebettetes Objektfeld zu beschreiben (z. B. `dcat:distribution` → `Distribution_Shape`).

- Erster Parse-Durchlauf: `SHACLParser` liest alle `NodeShape`s in der Datei unabhängig voneinander in `rawShapes` ein.
- Zweiter Durchlauf: Für jedes Feld mit `pv:mappingLink` wird die referenzierte `NodeShape` nachgeschlagen; ihre Felder werden als `field.subFields` an das verlinkende Feld gehängt, und der Feldtyp wird auf `object` gesetzt.
- Die verlinkte `NodeShape` wird zusätzlich als `embedded` markiert und dadurch von `FormConfigResolver` aus der Top-Level-Feldliste ausgeschlossen — sie taucht im Formular ausschließlich als `subFields` des verlinkenden Felds auf, nicht als eigenständiges Root-Feld (siehe auch [`rootClass`](./configuration.md#rootclass) in der Konfigurationsreferenz).
- `BaseConfigResolver.resolveFields()` überspringt beim Zusammenführen zusätzlich jede `NodeShape` ohne `sh:targetClass` — das betrifft SHACL-Logik-Hilfsshapes (z. B. `sh:or`/`sh:not`-Kompositionen für bedingte Pflichtfelder, wie sie das DZG-Profil für seine Dataproduct-Validierung verwendet), die sonst eine echte Felddefinition mit einem leeren Stub derselben ID überschreiben könnten.

---

## Distributionen / DistributionEditor

`DistributionEditor.vue` ist die zentrale Komponente für die Bearbeitung von `dcat:distribution`-Feldern. Sie unterstützt zwei Modi, die über `field.distributionMode` gesteuert werden:

| Modus | Wert | Verhalten |
|---|---|---|
| Modal | `"modal"` (Standard) | Kompakte Kartenliste; Klick auf „Bearbeiten" öffnet ein Modal-Overlay (`DistributionModal.vue`) |
| Inline | `"inline"` | Aufklappbare Karten; das Formular wird direkt in der Seite angezeigt |

`DistributionForm.vue` rendert die Formularfelder einer einzelnen Distribution **generisch aus `field.subFields`** — über dieselbe `FieldGroup.vue`-Pipeline wie Top-Level-Felder und `ObjectField.vue` (siehe [Konfigurationsauflösung](#konfigurationsauflösung) unten). Es gibt keine hartcodierte Feldliste mehr; die Auswahl, Reihenfolge und Konfiguration der Distributionsfelder kommt vollständig aus der UI-Config (siehe `subFields` bei [`distribution-editor`](./configuration.md#distribution-editor--distributions-liste)). Die einzige feste Ausnahme ist das optionale Datei-Upload-Widget (`field.fileUpload`), das oberhalb der generischen Felder gerendert wird und beim erfolgreichen Upload `dcat:accessURL`/`dcat:downloadURL` befüllt.

`DistributionForm.vue` wird von beiden Modi genutzt — entweder direkt in den Inline-Karten oder über `DistributionModal.vue`.

Props von `DistributionEditor.vue`:

- `field` – Feldkonfiguration (inkl. `field.distributionMode`, `field.subFields`, `field.fileUpload`)
- `modelValue` – Array von Distribution-Objekten
- `lang` – Anzeigesprache
- `showErrors` – wie bei `FieldGroup`, steuert die Sichtbarkeit von Validierungsfehlern (im Wizard: erst nach Schrittwechsel-Versuch)

Ein neues, leeres Distribution-Objekt wird aus `field.subFields` abgeleitet (`defaultFieldValue()` in `src/config/fieldDefaults.js` — dieselbe Regel wie `App.vue`s `buildDefaultFormData`), nicht mehr aus einer hartcodierten Objektvorlage. `dct:format`-Optionen werden wie jedes andere `select`-Feld über `optionsSource` beim Konfigurations-Laden aufgelöst (`BaseConfigResolver.resolveVocabularies` rekursiert dafür in `field.subFields`).

Der aktive Modus kann zur Laufzeit über den Toggle-Button im Header umgeschaltet werden (siehe `toggleDistributionMode()` in App.vue).

### Datei-Upload (`FileUploader.js`)

`src/services/FileUploader.js` kapselt den HTTP-Upload einer Datei an eine externe API. Konfiguriert über das `fileUpload`-Objekt im Feldconfig (siehe `configuration.md`).

Unterstützte Strategien: `POST` (multipart/form-data) und `PUT` (Datei direkt im Body). Die Antwort wird als Plaintext-URL oder als JSON mit konfigurierbarem Feldpfad ausgewertet.

#### Auth-Provider-Hook

OntoForm verwaltet selbst keine Zugangsdaten. Die einbettende Anwendung registriert eine async Funktion, die Auth-Header liefert:

```js
FileUploader.setAuthProvider(async (config) => ({
  Authorization: `Bearer ${myAuthStore.getToken()}`
}))
```

Die Funktion wird vor jedem Upload aufgerufen. Ihr Rückgabewert wird mit den statischen `config.headers` gemergt (Provider-Header haben Vorrang). Mit `FileUploader.setAuthProvider(null)` wird der Hook entfernt.

Das optionale Feld `auth.type` in der Konfiguration (`"bearer"`, `"apikey"`, …) ist ein reiner Hinweis für Entwickler — OntoForm wertet ihn nicht aus.

---

## Konfigurationsauflösung

**Formular (FormConfigResolver):**

```
SHACL-Shape (.ttl)
        │
        ▼
  SHACLParser.parse()
        │
        ├──── ui-config.<standard>.json
        │           │
        ▼           ▼
     merge (UI überschreibt SHACL)
        │
        ▼
  resolveVocabularies()
  (VocabularyLoader, parallel, gecacht)
        │
        ▼
   FormConfig { standard, version, groups, fields }
```

**Viewer (ViewConfigResolver):**

```
ui-view-config.<standard>.json  +  ui-config.<standard>.json  (parallel)
        │                                    │
        │           form fields als Basis ◄──┘
        ▼
  merge (view overrides überschreiben form fields)
        │
        ├──── SHACL-Shape (.ttl)
        │           │
        ▼           ▼
  resolveFields() (BaseConfigResolver)
        │
        ▼
  Sections / Tabs filtern (visible: false ausschließen)
        │
        ▼
   ViewConfig { standard, version, rootClass, sections, fields }
```

Wenn keine `ui-view-config.<standard>.json` existiert, konvertiert `ViewConfigResolver` die `groups` der Formular-Konfiguration automatisch zu flachen Sections als Fallback.

---

## Validierung

`useValidation.js` exportiert:

- `validateField(field, value, lang, formData?)` → `string[]` (Fehler)
- `validateForm(config, formData, lang)` → `{[fieldId]: string[]}` (nur Felder mit Fehlern)

Regeln:
1. Pflichtprüfung (`field.required` oder `evaluateRequiredIf(field.requiredIf, formData)`) — wenn Feld leer: Fehler, weiterer Validator wird nicht mehr ausgeführt
2. Numerische Prüfung (`field.type === "number"`) — **fest eingebaut**, unabhängig von `field.validate`: gültige Zahl; zusätzlich nicht-negativ bzw. ganzzahlig, je nachdem was `field.datatype` verlangt (z. B. `xsd:nonNegativeInteger` → beides, `xsd:decimal` → keines) — nur wenn das Feld einen Wert hat
3. Validator (`field.validate`) — **nur wenn Feld einen Wert hat** (leere optionale Felder sind immer gültig)
4. Unterfelder bei `object`-Typ: rekursive Validierung

Im Wizard-Modus wird nur die aktuelle Gruppe validiert (`groupFieldErrors(currentGroup)`), wenn „Weiter" geklickt wird.

---

## Compute-Funktionen

`fieldComputes.js` exportiert:

- `fieldComputeFns`: benannte Funktionen
- `applyComputes(config, formData, lang)` → `Promise<formData>`: wendet alle Compute-Funktionen an und füllt anschließend alle leeren `generate`-Felder (via `applyGenerates`); gibt neues `formData` zurück (nur bei tatsächlicher Änderung)

**Signatur**: `(formData, lang, fieldId) => value | undefined`

`fieldId` als drittes Argument ermöglicht selbstreferentielle Prüfungen (z. B. `setTodayIfTitleAndEmpty` prüft `data[fieldId]`).

`applyComputes` ist idempotent: Die Compute-Funktionen prüfen auf Gleichheit vor der Zuweisung, und `applyGenerates` füllt nur noch leere Felder. Deshalb ist ein erneuter Aufruf ohne Effekt — sicher, auch wenn die Funktion mehrfach (z. B. zusätzlich in der Host-App) aufgerufen wird.

**Auszuführung:** `applyComputes` iteriert über die komplette `fields`-Map, unabhängig von `visible` — versteckte Felder werden also genauso befüllt wie sichtbare. `MetadataForm.handleExport()` ruft sie direkt vor dem `export`-Event auf, damit jede Einbettung (Demo-App und Library) garantierte, vollständige Daten an die Host-App übergibt. Sichtbare `generate`-Felder füllen ihre Feld-Komponenten (`TextField`/`URIField`) zusätzlich bereits beim Mount für die UI.

---

## Datenfluss

```
Nutzer-Eingabe
      │
      ▼
MetadataForm emittiert update:modelValue
      │
      ▼
Host-App (v-model): formData = event → MetadataForm re-rendert
```

**Auto-Fill (Compute/Generate) — beim Export:**

```
Export-Button (MetadataForm.handleExport)
      │
      ▼
applyComputes(config, modelValue, lang)  ← asynchron; Compute + Generate,
                                           alle Felder inkl. "visible": false
      │
      ▼
nur bei tatsächlicher Änderung: update:modelValue emittieren
      │
      ▼
"remember"-Werte in SuggestionsStore speichern → export-Event
```

**Import-Fluss:**

```
ImportPanel: Datei/Text → RDFImporter → importiertes Objekt
      │
      ▼
Host-App (v-model): formData = { ...formData, ...importiertes Objekt }
```

---

## Vorschläge aus früheren Eingaben (`SuggestionsStore.js`)

`src/services/SuggestionsStore.js` verwaltet Vorschlagswerte für Felder mit `"remember": true`.

**Zwei Quellen (Priorität: Kontext > localStorage):**

| Quelle | Beschreibung |
|---|---|
| User Context | Vom einbettenden System per `suggestionsStore.setUserContext(map)` injiziert; nie in localStorage gespeichert |
| localStorage | Von OntoForm beim Export automatisch gespeichert; max. 5 Werte pro Feld |

**API:**

```js
suggestionsStore.setUserContext({ 'dct:publisher': [...], 'dcat:contactPoint': [...] })
suggestionsStore.get('dct:publisher')        // → alle Vorschläge (Kontext + localStorage)
suggestionsStore.save('dct:publisher', val)  // in localStorage schreiben
suggestionsStore.clear('dct:publisher')      // localStorage-Einträge löschen
suggestionsStore.label(value)               // → lesbare Kurzbezeichnung für Anzeige
```

`FieldSuggestions.vue` ist die zugehörige UI-Komponente (Chip-Leiste). Sie ist in `ObjectField.vue` und `TextField.vue` eingebunden und wird aktiviert, wenn `field.remember === true`.

---

## Feldkomponenten-Zuordnung (`fieldComponentMap.js`)

`src/config/fieldComponentMap.js` ist die zentrale Zuordnung Feldtyp → Vue-Komponente, aber sie enthält **nur Blatt-Feldtypen** (`text`, `textarea`, `select`, `date`, `uri`, `langstring`, `multiselect`, `map`, `searchselect`) — bewusst **ohne** `object` und `distribution-editor`:

```js
export const fieldComponentMap = {
  text: TextField, textarea: TextareaField, select: SelectField, date: DateField,
  uri: URIField, langstring: LangStringField, multiselect: MultiSelectField,
  map: MapField, searchselect: SearchSelectField,
}
export function fieldComponent(field, extra) {
  return (extra && extra[field.type]) || fieldComponentMap[field.type] || TextField
}
```

**Warum `object`/`distribution-editor` fehlen (zirkuläre Importe):** `ObjectField.vue` und `DistributionForm.vue` importieren `fieldComponentMap.js`, um ihre eigenen `subFields` zu rendern. Würde `fieldComponentMap.js` umgekehrt `ObjectField.vue`/`DistributionEditor.vue` importieren, entstünde ein Importzyklus (`fieldComponentMap → ObjectField → fieldComponentMap`), der unter Vite/Rollup im Library-Build dazu führt, dass Rollup die betroffenen Komponenten zwangsweise in separate Chunks auslagert — `dist/onto-form.es.js` wird dann fast leer, der eigentliche Code landet in zusätzlichen, nicht dokumentierten Chunk-Dateien. Im Dev-Server äußert sich derselbe Zyklus zusätzlich als „Cannot access '...' before initialization" (TDZ) beim ersten Laden.

Jeder Aufrufer erweitert die Basis-Map stattdessen lokal um das, was er tatsächlich braucht, über den zweiten `extra`-Parameter von `fieldComponent()`:

| Aufrufer | Erweiterung | Warum unproblematisch |
|---|---|---|
| `MetadataForm.vue` | `{ object: ObjectField, 'distribution-editor': DistributionEditor }` | Wird von keiner der beiden importiert — kein Zyklus |
| `ObjectField.vue` | `{ object: getCurrentInstance().type }` | Selbstreferenz für rekursive Verschachtelung (z. B. Adress-Unterobjekt in einem Agent-Unterobjekt) — kein Import nötig, daher kein Zyklus |
| `DistributionForm.vue` | `{ object: ObjectField }` | Direkter Import von `ObjectField.vue` ist sicher, da diese Datei ihrerseits nie `DistributionForm.vue`/`DistributionEditor.vue` importiert |

`distribution-editor` als Unterfeld-Typ innerhalb eines `object`- oder `distribution-editor`-Felds wird bewusst nicht unterstützt (keine reale DCAT-Shape verschachtelt Distributionslisten ineinander).

### `ObjectField.vue` und `DistributionForm.vue` delegieren an `FieldGroup.vue`

Beide Komponenten rendern ihre `subFields` nicht mit einer eigenen, reduzierten Logik, sondern instanziieren `FieldGroup.vue` — dieselbe Komponente, die auch Top-Level-Felder rendert. Dadurch erhalten Unterfelder automatisch alle Features, die Top-Level-Felder haben: `RepeatableField`-Einbettung bei `multiple: true`, Transform-Anzeige/-Kodierung, Fehleranzeige pro Feld, und Komponentenauswahl über dieselbe `fieldComponentMap`.

- `ObjectField.vue` filtert `field.subFields` nach `visible`/`visibleIf` (ausgewertet gegen das **Unterobjekt selbst**, nicht die globalen Formulardaten) und validiert sie über `validateField()` aus `useValidation.js`.
- `DistributionForm.vue` macht dasselbe für ein einzelnes Distribution-Objekt; das Datei-Upload-Widget bleibt eine feste Zusatzkomponente oberhalb der generischen Felder.
- `useValidation.js`s `validateField()` validiert `subFields` rekursiv für zwei Formen: ein einzelnes Unterobjekt (`field.type === 'object'`) und ein Array von Unterobjekten (`field.subFields` + Array-Wert, z. B. `distribution-editor`) — Fehler werden pro Array-Element mit `#<Index>:`-Präfix gesammelt.
- `FieldGroup.vue` berechnet für jedes Feld `field.required || evaluateRequiredIf(field.requiredIf, props.modelValue)` in seinem **eigenen** Scope (Root-Formulardaten auf oberster Ebene, Unterobjekt eine Ebene tiefer) und reicht das Ergebnis als `parentRequired`-Prop an `object`/`distribution-editor`-Felder weiter. `ObjectField.vue` zeigt Unterfeld-Fehler nur an, wenn `parentRequired` zutrifft oder das Objekt bereits befüllt wurde (`objectHasInput`) — verhindert, dass ein bedingt nicht-erforderliches Objektfeld (z. B. `dct:temporal` bei einem DZG-Dataproduct, dessen `requiredIf` aktuell `false` ergibt) verfrüht Pflichtfeld-Fehler auf seinen unberührten Unterfeldern zeigt.

### `subFields`-Normalisierung in `SHACLParser.js`

`SHACLParser.js` setzt `field.subFields` bei `pv:mappingLink` immer als **Array** (`Object.values(linkedShape.fields)`), nie als Objekt. Vor dieser Vereinheitlichung war das SHACL-abgeleitete `subFields` ein Objekt (`{ [fieldId]: fieldDef }`), während handgeschriebene `subFields` in `ui-config.*.json` immer Arrays waren — eine Inkonsistenz, die zu `.filter is not a function`-artigen Fehlern führen konnte, sobald ein `object`-Feld ausschließlich auf SHACL-abgeleitete Unterfelder ohne UI-Config-Override angewiesen war.

---

## Build & Packaging

`vite.config.js` unterscheidet zwei Build-Modi über Vites `--mode`-Flag:

| Modus | Befehl | Entry Point | Ausgabe |
|---|---|---|---|
| Demo-App (Standard) | `npm run build` (`vite build`) | `src/main.js` | `dist/index.html`, `dist/assets/index-*.{js,css}` |
| Library | `npm run build:lib` (`vite build --mode lib`) | `src/index.js` | `dist/onto-form.{es.js,umd.cjs,css}` |

Beide Modi schreiben nach `dist/` mit `emptyOutDir: true` — sie **überschreiben sich gegenseitig**. Nach einem `npm run build` liegt kein Library-Bundle mehr in `dist/`, und umgekehrt. Wer beide Ausgaben gleichzeitig braucht (z. B. zum manuellen Vergleich), muss unterschiedliche `--outDir`-Werte übergeben.

Im Library-Modus sind `vue`, `leaflet` und `@geoman-io/leaflet-geoman-free` **externe** Abhängigkeiten (`rollupOptions.external`), und `public/` wird nicht nach `dist/` kopiert (es wird als `public/` mitgeliefert). Leaflet und Geoman greifen beim Import auf `window` zu; würden sie ins Bundle eingebaut, liefe das beim Laden (`require` des UMD-Bundles, Server-Rendering) in einen `window is not defined`-Fehler. Die Karten-Komponenten laden sie deshalb erst im Browser und erst bei Bedarf über `src/services/leafletLoader.js`.

**Warum `--mode` statt einer Umgebungsvariable:** Eine frühere Version steuerte den Modus über `BUILD_LIB=1 vite build`. Das funktioniert nur in POSIX-Shells (bash/zsh); unter Windows `cmd.exe` müsste es `set BUILD_LIB=1&& vite build` heißen — eine Schreibweise, die auf bash/zsh wiederum keine Umgebungsvariable setzt, sondern `vite build` einfach ohne die Variable ausführt. Das führte auf Linux/macOS dazu, dass `npm run build:lib` **stillschweigend den Demo-App-Build statt des Library-Builds** erzeugte (kein Fehler, nur die falsche Ausgabe — `dist/onto-form.es.js` fehlte komplett). Vites natives `--mode`-Flag (`vite build --mode lib`, ausgewertet in `vite.config.js` über `defineConfig(({ mode }) => ...)`) ist plattformunabhängig und braucht kein Zusatzpaket wie `cross-env`.

### `dist/` wird nicht committet — `prepare`-Skript baut automatisch

`dist/` ist in `.gitignore` und wird **nicht** ins Repository committet. Stattdessen baut das `prepare`-npm-Skript (`"prepare": "npm run build:lib"`) die Library automatisch:

- **Git-Abhängigkeit** (`npm install git+...`) oder **lokale Entwicklung** (`npm install` im geklonten Repo): npm führt `prepare` nach dem Klonen/Installieren aus. Für Git-Abhängigkeiten installiert npm dabei auch die `devDependencies` des installierten Pakets (hier: `vite`, `@vitejs/plugin-vue`) — ohne die wäre `vite build` nicht ausführbar. Das Host-Projekt selbst braucht diese Pakete nicht zu installieren.
- **Registry-Install** (`npm install @reicharm/onto-form`): `prepublishOnly` hat `dist/` bereits vor dem `npm publish` gebaut; das `files`-Feld in `package.json` sorgt dafür, dass nur `dist/`, `public/`, `src/index.d.ts` und `LICENSE` in den Tarball wandern.

**Wichtig für Contributor:** Ein PR, der `src/` ändert, muss `dist/` nicht mehr mit committen (anders als früher) — der `prepare`-Hook baut es beim nächsten Install neu. Es reicht, dass `npm run build:lib` lokal fehlerfrei durchläuft, bevor gemerged wird.

---

## Erweiterung

### Neuen Standard hinzufügen

1. SHACL-Shape als `.ttl` unter `public/shacl/` ablegen
2. UI-Config als `.json` unter `public/config/ui-config.<id>.json` anlegen
3. Standard-Eintrag in `App.vue` im `standards`-Array ergänzen

### Neue Compute-Funktion

In `src/config/fieldComputes.js` unter `fieldComputeFns` ergänzen:

```js
meineFunktion: (data, lang, fieldId) => {
  return data['dct:title'] ? 'berechneter Wert' : undefined
}
```

Im UI-Config-Feld referenzieren: `"compute": "meineFunktion"`

### Neues Vokabular

Lokale JSON-Datei unter `public/vocabularies/<name>.json` im nativen Format ablegen:

```json
[
  { "value": "http://...", "label": { "de": "Bezeichnung", "en": "Label" } }
]
```

Im Feld konfigurieren:

```json
"optionsSource": "/vocabularies/<name>.json"
```

### Neuer Feldtyp

1. Vue-Komponente unter `src/components/fields/` anlegen
2. In `src/config/fieldComponentMap.js` eintragen — steht damit automatisch für Top-Level-Felder, `object`-Unterfelder und `distribution-editor`-Unterfelder gleichermaßen zur Verfügung
3. In `RDFExporter.js` (`buildObjects`) und `RDFImporter.js` (`_toFormValue`) Serialisierung/Deserialisierung ergänzen — beide arbeiten rekursiv, ein Eintrag gilt automatisch für Top-Level-Felder und Unterfelder
