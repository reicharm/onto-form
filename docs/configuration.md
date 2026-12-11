# Konfigurationsreferenz – OntoForm

Die Formularkonfiguration setzt sich aus zwei Quellen zusammen:

1. **SHACL-Shape** (z. B. `public/shacl/dcat-ap-at.ttl`) – liefert Feldtypen, Kardinalität, Pflichtfelder
2. **UI-Config** (z. B. `public/config/ui-config.dcat-ap-at.json`) – erweitert und überschreibt SHACL-Daten für die Anzeige

`FormConfigResolver` lädt beide, merged sie und löst externe Vokabulare auf.

---

## UI-Config: Struktur

```json
{
  "standard": "dcat-ap-at",
  "version": "2.0",
  "wizard": true,
  "groups": [ ... ],
  "fields": { ... }
}
```

### `wizard`

`true` aktiviert den Schritt-Assistenten als Standard beim Start. Standardmäßig `true` für alle drei vordefinierten Standards. Der Nutzer kann über den Header-Button jederzeit zwischen Wizard und Einzel-Seite wechseln.

### `showProgress`

`true` blendet unterhalb des Schritt-Indikators (nur im Wizard-Modus) einen Fortschrittsbalken ein. Er zeigt, wie viele der sichtbaren Felder bereits einen Wert enthalten.

```json
{
  "standard": "dcat-ap-at",
  "wizard": true,
  "showProgress": true
}
```

- Gezählt werden alle sichtbaren Felder aus allen Gruppen (inkl. konditionell sichtbarer Felder)
- Rechts neben dem Balken: `ausgefüllt / gesamt` als Zahl
- Der Balken aktualisiert sich reaktiv bei jeder Eingabe
- Standardmäßig `false` (nicht angezeigt)

### `rootClass`

Wählt aus, welche SHACL-`NodeShape` als Wurzel des Formulars dient, wenn die Shape-Datei mehrere `NodeShape`s mit `sh:targetClass` definiert (z. B. zusätzlich zu `dcat:Dataset` eine `dcat:Catalog`-Shape in derselben Datei).

```json
{
  "standard": "dcat-ap-at-catalogue",
  "rootClass": "dcat:Catalog"
}
```

- `FormConfigResolver` übernimmt nur Felder aus `NodeShape`s, deren `sh:targetClass` (kompaktiert) mit `rootClass` übereinstimmt; alle anderen Top-Level-Shapes in derselben Datei werden ignoriert.
- Fehlt `rootClass`, wird `dcat:Dataset` als Default verwendet.
- `rootClass` wird zusätzlich an `RDFExporter`/`RDFImporter` weitergereicht und bestimmt dort den `@type`/`rdf:type` des Wurzelknotens beim Export bzw. welcher RDF-Typ beim Import als Wurzelsubjekt erkannt wird.
- Eingebettete Shapes (z. B. `dcat:Distribution`, referenziert über `pv:mappingLink`, siehe [technical.md](./technical.md#pvmappinglink)) werden unabhängig von `rootClass` immer als Unterfelder aufgelöst, nicht als eigenständige Root-Kandidaten.

### `shaclSource`

Überschreibt, welche SHACL-Datei geladen wird, falls sie nicht `shacl/${standard}.ttl` heißt. Damit können mehrere UI-Configs (z. B. ein Dataset- und ein Catalogue-Formular) dieselbe SHACL-Datei teilen, ohne sie zu duplizieren:

```json
{
  "standard": "dcat-ap-at-catalogue",
  "rootClass": "dcat:Catalog",
  "shaclSource": "dcat-ap-at"
}
```

- `FormConfigResolver` lädt dann `shacl/dcat-ap-at.ttl` statt `shacl/dcat-ap-at-catalogue.ttl` (welche nicht existieren müsste).
- Fehlt `shaclSource`, wird wie bisher `shacl/${standard}.ttl` geladen.
- In Kombination mit `rootClass` lässt sich so z. B. eine `dcat:Catalog`-Shape aus derselben SHACL-Datei wie das Dataset-Formular als eigenständiges Formular anbieten (siehe `public/config/ui-config.dcat-ap-at-catalogue.json`).

### `cssClass`

Fügt dem Wurzel-Element des gesamten Formulars (`<div class="metadata-form ontoform">`) eine oder mehrere zusätzliche CSS-Klassen hinzu. Damit lässt sich das Erscheinungsbild pro Standard anpassen, ohne den internen HTML-Baum zu verändern.

```json
{
  "standard": "dcat-ap-at",
  "cssClass": "my-form theme-compact"
}
```

- Mehrere Klassen werden als leerzeichengetrennter String angegeben.
- Fehlt `cssClass`, werden keine zusätzlichen Klassen gesetzt.
- `cssClass` kann auch auf Gruppen- und Feldebene gesetzt werden (siehe unten).

---

## Gruppen (`groups`)

Jede Gruppe entspricht einem Schritt im Wizard bzw. einem Abschnitt auf der Einzel-Seite.

```json
{
  "id": "basic",
  "label": { "de": "Grundinformationen", "en": "Basic Information" },
  "fields": ["dct:title", "dct:description", "dct:identifier"],
  "visible": true
}
```

| Eigenschaft | Typ | Beschreibung |
|---|---|---|
| `id` | string | Eindeutige ID der Gruppe |
| `label` | `{de, en}` | Angezeigter Name |
| `fields` | string[] | Geordnete Liste der Feld-IDs |
| `visible` | boolean | `false` blendet die Gruppe aus (Standard: `true`) |
| `cssClass` | string | Zusätzliche CSS-Klasse(n) für das `<div class="form-group">` dieser Gruppe |

---

## Felder (`fields`)

```json
"dct:title": {
  "type": "langstring",
  "required": true,
  "label": { "de": "Titel", "en": "Title" },
  "placeholder": { "de": "Titel eingeben", "en": "Enter title" },
  "hint": { "de": "...", "en": "..." },
  "errorMessages": {
    "required": { "de": "Titel ist erforderlich", "en": "Title is required" }
  },
  "order": 1,
  "visible": true,
  "multiple": false,
  "compute": "setTodayIfTitleAndEmpty",
  "validate": "isURI",
  "options": [...],
  "optionsSource": "https://...",
  "optionsSourceFallback": "/vocabularies/..."
}
```

### Allgemeine Eigenschaften

| Eigenschaft | Typ | Beschreibung |
|---|---|---|
| `type` | string | Feldtyp (siehe unten) |
| `required` | boolean | Statisches Pflichtfeld |
| `requiredIf` | string | Bedingtes Pflichtfeld – Name einer Funktion aus `fieldVisibility.js` (siehe unten) |
| `label` | `{de, en}` | Feldbezeichnung |
| `placeholder` | `{de, en}` | Platzhaltertext |
| `hint` | `{de, en}` | Hilfetext unter dem Feld |
| `errorMessages` | object | Eigene Fehlermeldungen (siehe unten) |
| `order` | number | Reihenfolge innerhalb der Gruppe |
| `visible` | boolean | `false` = Feld unsichtbar (aber weiterhin aktiv für Berechnung und Export) |
| `path` | string | RDF-Property des Feldes, falls sie von der Feld-ID abweicht — damit kann eine Property mehrfach im Formular stehen (siehe unten) |
| `valuePattern` | string | Regulärer Ausdruck: Werte, die beim Import diesem Feld zugeordnet werden (nur bei mehreren Feldern mit derselben Property) |
| `readonly` | boolean | `true` = Feld wird angezeigt, ist aber nicht änderbar; Wert kommt aus `defaultValue`, `compute`, `generate` oder vom Host (siehe unten) |
| `multiple` | boolean | Wiederholbares Feld (RepeatableField) |
| `defaultValue` | any | Standardwert, wenn das Feld noch keinen Wert hat (auch für versteckte Felder) |
| `generate` | string | Name eines ID-Generators (siehe unten) |
| `generateOptions` | object | Optionen für den Generator (z. B. `prefix`) |
| `remember` | boolean | Frühere Eingaben als Vorschläge anbieten (siehe unten) |
| `cssClass` | string | Zusätzliche CSS-Klasse(n) für das `<div class="field-wrapper">` dieses Feldes |

### Feldtypen

| Wert | Komponente | Beschreibung |
|---|---|---|
| `text` | `TextField` | Einzeiliger Text |
| `number` | `NumberField` | Numerische Eingabe (`<input type="number">`); `min`/`step` und der Export-Datentyp werden aus `field.datatype` abgeleitet (z. B. `"xsd:nonNegativeInteger"` → `min="0"`, `step="1"`) |
| `textarea` | `TextareaField` | Mehrzeiliger Text |
| `langstring` | `LangStringField` | Sprachspezifischer Text (Sprachkürzel → Wert); mit `multiline: true` mehrzeilig (siehe unten) |
| `uri` | `URIField` | URI-Eingabe |
| `date` | `DateField` | Datum (ISO 8601) |
| `select` | `SelectField` | Einzelauswahl (natives `<select>`) |
| `searchselect` | `SearchSelectField` | Einzelauswahl mit integriertem Suchfeld — empfohlen für große Vokabulare |
| `multiselect` | `MultiSelectField` | Mehrfachauswahl (Checkbox-Liste); wird nie in `RepeatableField` eingebettet, auch wenn SHACL `multiple: true` setzt |
| `object` | `ObjectField` | Zusammengesetztes Feld mit Unterfeldern |
| `distribution-editor` | `DistributionEditor` | Liste von DCAT-Distributionen mit eigenem Bearbeitungsformular |

#### `searchselect` – Auswahl mit Suchfeld

Für große Vokabulare (z. B. Sprachen, Dateiformate, Lizenzen) ist `searchselect` die empfohlene Alternative zu `select`. Das Feld zeigt einen anklickbaren Trigger; ein Klick öffnet ein Panel mit Suchfeld und gefilterter Optionsliste.

```json
"dct:language": {
  "type": "searchselect",
  "label": { "de": "Sprache", "en": "Language" },
  "optionsSource": "https://publications.europa.eu/resource/authority/language.json",
  "optionsSourceFallback": "/vocabularies/language.json"
}
```

Features: Tippen filtert die Liste, Pfeiltasten navigieren, Enter wählt aus, Escape schließt, × löscht die Auswahl. Funktioniert in einfachen Feldern, Objekt-Subfeldern und `RepeatableField`.

---

### Validierung: `validate`

Referenziert eine benannte Validator-Funktion aus `fieldValidators.js`. Validatoren laufen **nur wenn das Feld einen Wert enthält** – leere optionale Felder sind immer gültig.

Vordefinierte Validatoren:

| Name | Prüfung |
|---|---|
| `isURI` | Gültige URI |
| `isEmail` | Gültige E-Mail-Adresse |
| `isDate` | Datum im Format YYYY-MM-DD |
| `isURIList` | Array von URIs (für mehrwertige URI-Felder) |
| `isWKTorGeoJSON` | WKT- oder GeoJSON-Geometrie |

### Berechnungen: `compute`

Referenziert eine benannte Funktion aus `fieldComputes.js`. Die Funktion erhält `(formData, lang, fieldId)` und gibt einen neuen Wert oder `undefined` zurück.

Vordefinierte Compute-Funktionen:

| Name | Verhalten |
|---|---|
| `setTodayIfTitle` | Setzt heute's Datum, wenn ein Titel vorhanden ist. **Überschreibt immer.** |
| `setTodayIfTitleAndEmpty` | Setzt heute's Datum nur wenn das Feld noch leer ist. Importierte/manuelle Werte bleiben erhalten. |
| `setToday` | Setzt immer das heutige Datum. |
| `setLanguageFromUI` | Setzt Sprach-URI aus der aktuellen UI-Sprache, wenn Feld leer. |

### Transforms: `transform` / `transformOptions`

Ein Transform trennt den **angezeigten Wert** vom **gespeicherten Wert**. Das Feld-Komponent sieht nur den Anzeigewert; `encode()` wandelt ihn vor dem Speichern automatisch um.

```json
"dct:identifier": {
  "type": "text",
  "transform": "uriSuffix",
  "transformOptions": { "prefix": "https://data.gv.at/dataset/" },
  "label": { "de": "Datensatz-ID", "en": "Dataset ID" },
  "placeholder": { "de": "mein-datensatz-2024", "en": "my-dataset-2024" }
}
```

Der Nutzer tippt nur `mein-datensatz-2024`; gespeichert und exportiert wird `https://data.gv.at/dataset/mein-datensatz-2024`. Unter dem Feld erscheint eine Vorschau des gespeicherten Werts.

Vordefinierte Transforms (`src/config/fieldTransforms.js`):

| Name | Anzeige | Gespeichert |
|---|---|---|
| `uriSuffix` | Letztes Pfadsegment der URI | Vollständige URI (Prefix aus `transformOptions.prefix` oder aus bestehendem Wert) |
| `stripPrefix` | Wert ohne konfigurierten Prefix | Wert mit Prefix |

Eigene Transforms: neue Einträge in `fieldTransforms.js` als `{ display(stored, opts), encode(display, opts, stored) }` — kein weiterer Code notwendig.

### Eigene Fehlermeldungen: `errorMessages`

Mit `errorMessages` können die Standard-Fehlermeldungen pro Fehlertyp und Sprache überschrieben werden:

```json
"dct:identifier": {
  "required": true,
  "validate": "isURI",
  "errorMessages": {
    "required": {
      "de": "Identifikator ist erforderlich",
      "en": "Identifier is required"
    }
  }
}
```

Aktuell unterstützter Schlüssel: `required`. Validator-Fehlermeldungen werden direkt in `fieldValidators.js` lokalisiert.

---

### Bedingte Pflichtfelder: `requiredIf`

Analog zu `visibleIf` kann ein Feld nur dann als Pflichtfeld gelten, wenn eine bestimmte Bedingung erfüllt ist:

```json
"dcatap:hvdCategory": {
  "type": "select",
  "visibleIf": "ifHVDLegislation",
  "requiredIf": "ifHVDLegislation",
  "label": { "de": "HVD-Kategorie", "en": "HVD Category" }
}
```

`requiredIf` referenziert dieselben Funktionen aus `fieldVisibility.js` wie `visibleIf`. Das Feld zeigt in der Übersicht einen Fehler und blockiert den Export, solange die Bedingung wahr ist und das Feld leer bleibt.

Kombination mit `visibleIf`: Wenn ein Feld sowohl `visibleIf` als auch `requiredIf` trägt, wird die Pflichtprüfung nur durchgeführt, wenn das Feld auch sichtbar ist — da `visibleIf`-Felder bei nicht erfüllter Bedingung vollständig aus dem DOM entfernt werden und nicht validiert werden.

---

### ID-Generatoren: `generate` / `generateOptions`

Für Felder vom Typ `text` oder `uri` kann automatisch ein Identifikator erzeugt werden:

```json
"dct:identifier": {
  "type": "text",
  "generate": "uuid",
  "generateOptions": { "prefix": "https://data.gv.at/dataset/" },
  "transform": "uriSuffix",
  "transformOptions": { "prefix": "https://data.gv.at/dataset/" }
}
```

**Verhalten:**
- Beim Öffnen eines leeren Formulars erzeugt `MetadataForm` automatisch einen Wert — auch für versteckte (`"visible": false`, `visibleIf` nicht erfüllt) und `readonly`-Felder. Ein vorhandener (z. B. importierter) Wert wird nie ersetzt.
- Bearbeitbare Felder bekommen pro geladener Konfiguration einmal einen Wert; leert der Nutzer das Feld danach, bleibt es leer. Versteckte und `readonly`-Felder werden dagegen immer wieder befüllt, sobald sie leer sind (z. B. wenn der Host das Formular zurücksetzt).
- Ein ↺-Button neben dem Eingabefeld ermöglicht das manuelle Neu-Generieren (nicht bei `readonly`).
- Bei `multiple: true` wird der Wert als Array-Eintrag gespeichert.
- `generateOptions.prefix` wird dem generierten Wert vorangestellt, um eine vollständige URI zu erzeugen.

Vordefinierte Generatoren (`src/config/idGenerators.js`):

| Name | Algorithmus | Beispielausgabe |
|---|---|---|
| `uuid` | RFC 4122 v4 UUID via `crypto.randomUUID()` | `https://data.gv.at/dataset/550e8400-e29b-41d4-a716-446655440000` |
| `slugDate` | Heutiges Datum + 4 Hex-Zeichen | `https://data.gv.at/dataset/2026-06-19-a3f1` |
| `nanoid` | 21 URL-sichere Zufallszeichen (`[A-Za-z0-9_-]`) | `https://data.gv.at/dataset/V1StGXR8_Z5jdHi6B-myT` |

**`generateOptions`:**
| Option | Typ | Beschreibung |
|---|---|---|
| `prefix` | string | Wird dem generierten Wert vorangestellt |
| `length` | number | Nur für `nanoid`: Länge der Zeichenkette (Standard: 21) |

Eigenen Generator hinzufügen: Eintrag in `src/config/idGenerators.js` unter `idGenerators` als synchrone oder asynchrone Funktion `(opts) => string`:

```js
// Beispiel: DOI per externe API
doi: async (opts) => {
  const res = await fetch('https://api.datacite.org/dois', { method: 'POST', ... })
  const data = await res.json()
  return data.data.attributes.doi
}
```

---

### Bedingte Sichtbarkeit: `visibleIf`

Referenziert eine benannte Funktion aus `fieldVisibility.js`. Das Feld wird nur angezeigt, wenn die Funktion `true` zurückgibt — sie wird bei jedem Render reaktiv gegen den aktuellen `formData`-Stand ausgewertet.

```json
"dcatap:hvdCategory": {
  "visibleIf": "ifHVDLegislation",
  "type": "select",
  "label": { "de": "HVD-Kategorie", "en": "HVD Category" }
}
```

Vordefinierte Visibility-Funktionen:

| Name | Bedingung |
|---|---|
| `ifHVDLegislation` | Wahr, wenn `dcatap:applicableLegislation` die URI der EU-HVD-Durchführungsverordnung (`2023/138`) enthält |

Neue Funktion hinzufügen: Eintrag in `src/config/fieldVisibility.js` unter `fieldVisibilityFns`:

```js
meineBedingung: (formData) => formData['dct:type'] === 'http://...'
```

Im Unterschied zu `"visible": false` (statisch, konfigurationszeit) ist `visibleIf` dynamisch und reagiert auf Nutzereingaben. Felder mit `visibleIf` werden bei nicht erfüllter Bedingung vollständig ausgeblendet — sie nehmen nicht an Validierung, aber weiterhin am Export teil, solange `formData` einen Wert enthält.

### Versteckte Felder: `"visible": false`

Felder mit `"visible": false` erscheinen nicht im Formular, werden aber weiterhin:
- mit `defaultValue` vorbelegt, durch `compute`-Funktionen befüllt und per `generate` mit einer ID versehen
- beim Export in JSON-LD/Turtle/RDF-XML ausgegeben

Dasselbe gilt für Felder, deren `visibleIf`-Bedingung gerade nicht erfüllt ist. Die automatischen Werte setzt `MetadataForm` selbst, unabhängig davon, ob das Feld gerendert wird — der Host muss dafür nichts tun, nur `v-model` binden.

Typischer Anwendungsfall: automatisch berechnete Metadaten (z. B. Erstellungsdatum), die nicht manuell bearbeitet werden sollen.

### Eine Property mehrfach im Formular: `path`

Normalerweise ist die Feld-ID die RDF-Property (`dcatap:applicableLegislation`). Ein Feld kann die Property stattdessen mit `path` angeben und eine beliebige eigene ID tragen. So erscheint dieselbe Property mehrmals im Formular, jeweils mit eigenem Label, Typ und eigenen Optionen:

```json
"groups": [
  { "id": "legal", "fields": ["dcatap:applicableLegislation", "dcatap:applicableLegislation#national"] }
],
"fields": {
  "dcatap:applicableLegislation": {
    "type": "select",
    "label": { "de": "Europäische Rechtsgrundlage", "en": "European Legal Basis" },
    "options": [ { "value": "http://data.europa.eu/eli/reg_impl/2023/138/oj", "label": { "de": "HVD-Verordnung", "en": "HVD Regulation" } } ]
  },
  "dcatap:applicableLegislation#national": {
    "path": "dcatap:applicableLegislation",
    "type": "uri",
    "multiple": true,
    "label": { "de": "Nationale Rechtsgrundlage", "en": "National Legal Basis" }
  }
}
```

- **Export:** Die Werte aller Felder mit derselben Property landen unter dieser einen Property, z. B. `dcatap:applicableLegislation <EU-ELI>, <RIS-ELI>`. Steht derselbe Wert in beiden Feldern, wird er nur einmal geschrieben.
- **Import:** Jeder Wert geht an das Feld, das ihn beansprucht. Ein Feld beansprucht einen Wert, wenn er unter seinen `options` steht oder auf sein `valuePattern` passt (regulärer Ausdruck, z. B. `"^https?://data\\.europa\\.eu/eli/"`). Alle übrigen Werte bekommt das Feld ohne `options` und `valuePattern` (das „Auffangfeld“), fehlt ein solches, das erste Feld. Es geht also kein Wert verloren.
- **SHACL:** Das zusätzliche Feld übernimmt die Definition der Property aus der Shape (Kardinalität, Knotenart, Datentyp …), aber nie `required`. `sh:minCount`/`sh:maxCount` werden bei der Validierung über alle Felder der Property gemeinsam gezählt; Meldungen verweisen auf das Feld, dessen ID die Property ist.
- **Feld-ID:** frei wählbar, muss in der Konfiguration eindeutig sein. Konvention: `<property>#<variante>`. Die ID ist auch der Schlüssel in `formData`, unter `formData['dcatap:applicableLegislation#national']` liegen also die nationalen Werte.
- `visibleIf`-/`requiredIf`-Funktionen sehen `formData` mit diesen Schlüsseln, d. h. `formData['dcatap:applicableLegislation']` enthält nur die Werte des EU-Feldes.
- In einer eigenen View-Config (`ui-view-config.*.json`) muss das zusätzliche Feld ebenfalls in einer Sektion stehen, sonst werden seine Werte in der Leseansicht nicht angezeigt.
- Nur für Felder der obersten Ebene, nicht für `subFields`.

### Schreibgeschützte Felder: `"readonly": true`

Ein `readonly`-Feld wird wie gewohnt angezeigt (inkl. Wert, Hinweis und Fehlermeldung), lässt sich aber nicht ändern. Typisch für Werte, die nur automatisch befüllt werden sollen und die der Nutzer sehen soll:

```json
"dct:identifier": {
  "type": "text",
  "readonly": true,
  "generate": "uuid",
  "generateOptions": { "prefix": "https://data.gv.at/dataset/" }
},
"dct:modified": {
  "type": "date",
  "readonly": true,
  "compute": "setToday"
}
```

- Alle Bedienelemente des Feldes sind deaktiviert — auch in wiederholbaren Feldern, Unterobjekten, Auswahllisten und Karten. Buttons (↺, Hinzufügen/Entfernen, Zeichenwerkzeuge, Vorschläge) werden ausgeblendet.
- Eingaben aus dem Feld selbst werden ignoriert. Der Wert kommt aus `defaultValue`, `compute`, `generate`, einem Import oder dem `v-model` des Hosts.
- Das Feld wird normal validiert und exportiert. Ein `required`-Feld, das `readonly` ist, muss also automatisch befüllt werden, sonst blockiert es den Export.
- Der Feld-Wrapper bekommt die Klasse `field-readonly` (für eigenes Styling).
- `readonly` funktioniert auch für Unterfelder (`subFields`) von Objektfeldern.

---

## Vokabulare

### Inline-Optionen: `options`

```json
"options": [
  { "value": "http://...", "label": { "de": "Deutsch", "en": "German" } }
]
```

### Externe Vokabulare: `optionsSource` / `optionsSourceFallback`

```json
"optionsSource": "https://publications.europa.eu/resource/authority/language.json",
"optionsSourceFallback": "/vocabularies/language.json"
```

- `optionsSource`: primäre URL (Web-API oder lokaler Pfad)
- `optionsSourceFallback`: Fallback, falls primäre Quelle fehlschlägt (z. B. CORS-Fehler) oder keine verwertbaren Einträge liefert (unbekanntes Antwortformat, leere Liste)

Externe Optionen werden beim Laden der Konfiguration parallel aufgelöst und gecacht. Inline-`options` werden **nach** den geladenen Optionen angehängt.

#### Unterstützte Antwortformate

| Format | Erkennung | Beschreibung |
|---|---|---|
| Nativ | `[{value, label}]` | Direktes Format des Editors |
| SKOS-lite | `[{uri, prefLabel}]` | URI als Wert, `prefLabel` als Sprachmap |
| JSON-LD | `{"@graph": [...]}` | Objekte mit `@id` und `skos:prefLabel` |
| SPARQL JSON | `{results: {bindings: [...]}}` | SPARQL-Ergebnis mit `concept`/`uri` und `label` |

#### Lokale Vokabulardateien

Lokale Dateien liegen unter `public/vocabularies/`. Beispiele:

- `public/vocabularies/language.json` – Sprachvokabular (Fallback)
- `public/vocabularies/data-theme.json` – Datenkategorien für `dcat:theme`

---

## Unterfelder (`subFields`)

Für Felder vom Typ `object`:

```json
"dcat:contactPoint": {
  "type": "object",
  "subFields": [
    { "id": "vcard:fn", "type": "text", "label": { "de": "Name", "en": "Name" }, "required": true },
    { "id": "vcard:hasEmail", "type": "text", "validate": "isEmail", "label": { "de": "E-Mail", "en": "Email" } }
  ]
}
```

Unterfelder unterstützen dieselben Eigenschaften wie Top-Level-Felder — siehe [„Gleiche Features wie Top-Level-Felder"](#gleiche-features-wie-top-level-felder) weiter unten.

Unterstützte Subfeld-Typen: alle Top-Level-Feldtypen (`text`, `textarea`, `uri`, `date`, `select`, `searchselect`, `langstring`, `multiselect`, `map`, `object`, `distribution-editor`). Ein Unterfeld vom Typ `object` verschachtelt sich rekursiv selbst — nützlich für mehrstufige SHACL-Shapes (z. B. ein Adress-Unterobjekt innerhalb eines Kontakt-Unterobjekts).

### `rdfType`

Optionale Eigenschaft auf `object`-Feldern. Gibt den RDF-Typ des Blank Nodes an:

```json
"dct:temporal": {
  "type": "object",
  "rdfType": "dct:PeriodOfTime",
  "label": { "de": "Zeitliche Abdeckung", "en": "Temporal Coverage" },
  "subFields": [
    { "id": "dcat:startDate", "type": "date", "label": { "de": "Von", "en": "Start date" } },
    { "id": "dcat:endDate",   "type": "date", "label": { "de": "Bis", "en": "End date" } }
  ]
}
```

Der Typ wird beim Export als `a dct:PeriodOfTime` (Turtle), `<dct:PeriodOfTime>` (RDF/XML) bzw. `"@type": "dct:PeriodOfTime"` (JSON-LD) ausgegeben und beim Import round-trip-sicher eingelesen.

#### Variabler RDF-Typ pro Eintrag (z. B. `vcard:Individual` vs. `vcard:Organization`)

`rdfType` legt einen **festen** Typ für alle Instanzen des Feldes fest. Soll der Nutzer den Typ selbst auswählen können — etwa bei `dcat:contactPoint`, wo eine Kontaktstelle laut vCard-Vokabular entweder `vcard:Organization` oder `vcard:Individual` ist —, lässt man `rdfType` weg und definiert stattdessen ein gewöhnliches `select`-Unterfeld mit der **Id `rdf:type`**:

```json
"dcat:contactPoint": {
  "type": "object",
  "label": { "de": "Kontaktstelle", "en": "Contact Point" },
  "subFields": [
    {
      "id": "rdf:type",
      "type": "select",
      "label": { "de": "Art der Kontaktstelle", "en": "Contact Point Type" },
      "options": [
        { "value": "vcard:Organization", "label": { "de": "Organisation", "en": "Organisation" } },
        { "value": "vcard:Individual",   "label": { "de": "Einzelperson", "en": "Individual" } }
      ]
    },
    { "id": "vcard:fn", "type": "text", "required": true, "label": { "de": "Name", "en": "Name" } }
  ]
}
```

Das funktioniert, weil `rdf:type` wie jede andere Unterfeld-Id als Schlüssel im Unterobjekt gespeichert wird (`{ "rdf:type": "vcard:Organization", "vcard:fn": "..." }`) — und `RDFExporter`/`RDFImporter` behandeln genau diesen Schlüssel bereits generisch als den RDF-Typ des Blank Node, unabhängig davon, ob er über `field.rdfType` (fester Wert) oder über ein Unterfeld (vom Nutzer gewählter Wert) gesetzt wurde. Es ist kein zusätzlicher Code nötig; die beiden Mechanismen sind austauschbar und ein Feld darf nur den einen oder den anderen verwenden, nicht beide gleichzeitig.

Hinweis: Ein `rdf:type`-Unterfeld hat — anders als `field.defaultValue` auf Top-Level-Feldern — bei einem neu angelegten, leeren Unterobjekt keinen vorausgewählten Wert; der Nutzer muss aktiv eine Option wählen, bevor beim Export ein `@type`/`a ...` geschrieben wird.

---

## Beispiel: Vollständige Feldkonfiguration

```json
"dct:language": {
  "type": "select",
  "label": { "de": "Sprache", "en": "Language" },
  "optionsSource": "https://publications.europa.eu/resource/authority/language.json",
  "optionsSourceFallback": "/vocabularies/language.json",
  "defaultValue": "http://publications.europa.eu/resource/authority/language/DEU",
  "order": 10,
  "visible": true
}
```

```json
"dct:modified": {
  "type": "date",
  "compute": "setTodayIfTitleAndEmpty",
  "label": { "de": "Zuletzt geändert", "en": "Last Modified" },
  "order": 5,
  "visible": true
}
```

---

## `fileUpload` – Datei-Upload für Distributionen

Optionale Eigenschaft auf Feldern vom Typ `distribution`. Aktiviert ein Upload-Widget in `DistributionForm`, mit dem Dateien direkt an eine API gesendet werden. Die zurückgegebene URL wird als `dcat:downloadURL` eingetragen.

```json
"dcat:distribution": {
  "fileUpload": {
    "enabled": true,
    "uploadUrl": "https://api.example.com/store/{filename}",
    "method": "POST",
    "formField": "file",
    "responseType": "text"
  }
}
```

### `fileUpload`-Eigenschaften

| Eigenschaft | Typ | Standard | Beschreibung |
|---|---|---|---|
| `enabled` | boolean | `false` | Widget einblenden |
| `uploadUrl` | string | — | Pflicht. API-Endpunkt; `{filename}` wird durch den URL-codierten Dateinamen ersetzt |
| `method` | `"POST"` \| `"PUT"` | `"POST"` | HTTP-Methode. POST → `multipart/form-data`; PUT → Datei direkt im Body |
| `formField` | string | `"file"` | Feldname im FormData (nur POST) |
| `responseType` | `"text"` \| `"json"` | `"text"` | Wie die API-Antwort ausgewertet wird |
| `responseUrlField` | string | `"url"` | JSON-Pfad zur Download-URL (Punkt-Notation, nur wenn `responseType: "json"`) |
| `headers` | object | — | Statische zusätzliche HTTP-Header (z. B. `Accept`) |
| `auth.type` | string | — | Hinweis für das einbettende System: `"bearer"`, `"apikey"`, `"basic"`, `"oauth2cc"` (OntoForm wertet diesen Wert selbst nicht aus) |

### Authentifizierung – Auth-Provider-Hook

OntoForm verwaltet keine Zugangsdaten. Stattdessen registriert die einbettende Anwendung einmalig eine async Funktion, die vor jedem Upload die benötigten Auth-Header zurückgibt. OntoForm ruft diese Funktion auf und fügt die Header in den Request ein.

```js
import { FileUploader } from '@reicharm/onto-form'

// Einmalig beim Start der einbettenden Anwendung aufrufen:
FileUploader.setAuthProvider(async (config) => {
  return { Authorization: `Bearer ${meinAuthStore.getToken()}` }
})
```

Die Funktion erhält das vollständige `fileUpload`-Konfigurationsobjekt, damit sie bei Bedarf pro Endpunkt unterschiedlich reagieren kann.

#### Beispiele

**Bearer-Token aus einem eigenen Auth-Store:**
```js
FileUploader.setAuthProvider(async (config) => ({
  Authorization: `Bearer ${myAuthStore.getToken()}`
}))
```

**API-Key:**
```js
FileUploader.setAuthProvider(async (config) => ({
  'X-API-Key': appConfig.uploadApiKey
}))
```

**Per-Endpunkt-Logik** (wenn mehrere Upload-APIs mit unterschiedlicher Auth):
```js
FileUploader.setAuthProvider(async (config) => {
  if (config.uploadUrl.startsWith('https://intern.example.com')) {
    return { Authorization: `Bearer ${internalStore.token}` }
  }
  return { 'X-API-Key': publicApiKey }
})
```

**OAuth 2.0 mit automatischem Token-Refresh** (Refresh-Logik liegt im Wrapper):
```js
FileUploader.setAuthProvider(async (config) => {
  const token = await oauthClient.getValidToken()  // kümmert sich selbst um Ablauf
  return { Authorization: `Bearer ${token}` }
})
```

**Keiner Auth** (Standard; auch explizit zurücksetzen):
```js
FileUploader.setAuthProvider(null)
```

#### Priorität der Header

Statische `headers` aus der Konfiguration werden zuerst gesetzt; Auth-Provider-Header werden danach gemergt und überschreiben bei Namenskonflikten die statischen Werte.

#### `auth.type` als Hinweis im Config

Das optionale Feld `auth.type` in der Konfiguration hat für OntoForm nur dokumentarischen Charakter — es wird nicht ausgewertet. Es dient als Hinweis für Entwickler, was die API erwartet:

```json
"fileUpload": {
  "enabled": true,
  "uploadUrl": "https://api.example.com/store/{filename}",
  "auth": { "type": "bearer" }
}
```

---

## `remember` – Vorschläge aus früheren Eingaben

Mit `"remember": true` auf einem Feld werden frühere Eingaben als klickbare Vorschläge direkt unter dem Feld angezeigt. Der Nutzer wählt aktiv einen Vorschlag aus — es gibt kein automatisches Ausfüllen. Bei Objekt-Feldern (z. B. Herausgeber, Kontaktstelle) wird das gesamte Objekt mit allen Unterfeldern übernommen.

```json
"dct:publisher": {
  "type": "object",
  "remember": true,
  "label": { "de": "Herausgeber", "en": "Publisher" },
  "subFields": [ ... ]
}
```

Vorschläge werden beim Export automatisch in `localStorage` gespeichert (maximal 5 pro Feld, neueste zuerst). Sie bleiben über Browser-Sessions erhalten und gehen nur verloren, wenn der Nutzer den localStorage leert.

### Vorschläge aus dem einbettenden System

Das einbettende System kann zusätzliche Vorschläge per Hook bereitstellen — z. B. aus dem Nutzerprofil oder einer Organisationsdatenbank. Diese erscheinen immer ganz oben in der Liste, noch vor den lokal gespeicherten Werten.

```js
import { suggestionsStore } from '@reicharm/onto-form'

// Einmalig beim Start der einbettenden Anwendung:
suggestionsStore.setUserContext({
  'dct:publisher': [
    {
      'foaf:name': 'Stadt Wien – Magistrat',
      'foaf:homepage': 'https://wien.gv.at',
      'foaf:mbox': 'opendata@wien.gv.at'
    }
  ],
  'dcat:contactPoint': [
    {
      'vcard:fn': 'Open Data Koordination',
      'vcard:hasEmail': 'opendata@wien.gv.at',
      'vcard:hasTelephone': '+43 1 4000-0'
    }
  ]
})
```

Die Werte für `dct:publisher` und `dcat:contactPoint` können aus denselben Nutzerdaten abgeleitet werden — die Feldstrukturen unterscheiden sich jedoch (`foaf:` vs. `vcard:`), daher werden sie separat übergeben.

### Manuelles Speichern

OntoForm speichert automatisch beim Export. Falls das einbettende System den Speichervorgang selbst steuert, kann es `save()` direkt aufrufen:

```js
import { suggestionsStore } from '@reicharm/onto-form'

suggestionsStore.save('dct:publisher', formData['dct:publisher'])
```

### Feldübergreifende Vorschläge (`suggestionsFrom` / `suggestionsMap`)

Ein Feld kann Vorschläge auch aus anderen Feldern beziehen — z. B. soll eine Eingabe bei Herausgeber auch bei Kontaktstelle als Vorschlag auftauchen. Da die Felder unterschiedliche Vokabulare verwenden (`foaf:` vs. `vcard:`), übersetzt `suggestionsMap` die Schlüssel beim Importieren.

```json
"dcat:contactPoint": {
  "type": "object",
  "remember": true,
  "suggestionsFrom": ["dct:publisher"],
  "suggestionsMap": {
    "foaf:name":     "vcard:fn",
    "foaf:mbox":     "vcard:hasEmail",
    "foaf:homepage": "vcard:hasURL"
  }
}
```

```json
"dct:publisher": {
  "type": "object",
  "remember": true,
  "suggestionsFrom": ["dcat:contactPoint"],
  "suggestionsMap": {
    "vcard:fn":       "foaf:name",
    "vcard:hasEmail": "foaf:mbox",
    "vcard:hasURL":   "foaf:homepage"
  }
}
```

**Reihenfolge der Vorschläge:** Eigene Vorschläge (context + localStorage) erscheinen zuerst, danach die umgemappten Vorschläge aus Fremdfeldern. Duplikate (nach Schlüsselumbenennung) werden entfernt. Unbekannte Schlüssel (kein Eintrag in `suggestionsMap`) werden unverändert übernommen.

`suggestionsFrom` kann mehrere Feld-IDs enthalten:

```json
"suggestionsFrom": ["dct:publisher", "dct:creator"]
```

### Gespeicherte Vorschläge löschen

```js
suggestionsStore.clear('dct:publisher')   // nur dieses Feld
suggestionsStore.setUserContext(null)      // Context des einbettenden Systems zurücksetzen
```

---

## SHACL-Integration

`SHACLParser` liest SHACL-Shapes aus Turtle-Dateien und extrahiert:

- Feldtypen (Mapping: XSD-Datentypen → interne Typen)
- Kardinalität (`sh:minCount`, `sh:maxCount`) → `required`, `multiple`
- Fehlermeldungen (`sh:message`)

UI-Config-Werte überschreiben SHACL-Werte bei Konflikten. Labels und Hints werden gemergt.


---

## `distribution-editor` – Distributions-Liste

Feldtyp für `dcat:distribution`. Rendert eine Liste von DCAT-Distribution-Objekten mit eigenem Formular (inline aufklappbar oder als Modal). Verfügbar für alle eingebauten Standards (`dcat-ap-at`, `geodcat`, `dcat-ap-3`, `dzg`, …), nicht auf einen einzelnen Standard beschränkt.

Das Formular jeder einzelnen Distribution wird — genau wie bei `object`-Feldern — vollständig aus `subFields` generiert. Es gibt keine fest verdrahtete Feldliste; jeder Standard kann eine eigene Auswahl, Reihenfolge und Konfiguration von Distributionsfeldern definieren:

```json
"dcat:distribution": {
  "type": "distribution-editor",
  "distributionMode": "modal",
  "label": { "de": "Distributionen", "en": "Distributions" },
  "fileUpload": { "enabled": true, "uploadUrl": "https://api.example.com/store/{filename}" },
  "subFields": [
    { "id": "dcat:accessURL", "type": "uri", "required": true, "validate": "isURI", "label": { "de": "Zugangs-URL", "en": "Access URL" } },
    { "id": "dcat:downloadURL", "type": "uri", "validate": "isURI", "label": { "de": "Download-URL", "en": "Download URL" } },
    { "id": "dct:title", "type": "text", "label": { "de": "Titel", "en": "Title" } },
    { "id": "dct:description", "type": "textarea", "label": { "de": "Beschreibung", "en": "Description" } },
    { "id": "dct:format", "type": "select", "label": { "de": "Dateiformat", "en": "File Format" }, "optionsSource": "/vocabularies/file-format.json" },
    { "id": "dcatap:availability", "type": "select", "label": { "de": "Verfügbarkeit", "en": "Availability" }, "options": [ /* ... */ ] }
  ]
}
```

| Eigenschaft | Typ | Standard | Beschreibung |
|---|---|---|---|
| `distributionMode` | `"modal"` \| `"inline"` | `"modal"` | Modal-Overlay oder direkt aufklappbare Karten |
| `subFields` | array | — | Felder einer einzelnen Distribution — gleiche Syntax und Feldtypen wie bei [`object`-Unterfeldern](#unterfelder-subfields) |
| `fileUpload` | object | — | Upload-Widget, siehe [`fileUpload`](#fileupload--datei-upload-für-distributionen) |

Die Reihenfolge der Distributionen kann per Drag-and-Drop (Griffsymbol ⠿) angepasst werden.

### Gleiche Features wie Top-Level-Felder

`subFields` — egal ob unter `object` oder `distribution-editor` — unterstützen dieselben Eigenschaften wie Top-Level-Felder in `fields`:

| Feature | Unterstützt | Hinweis |
|---|---|---|
| Alle Feldtypen (`text`, `select`, `langstring`, `map`, `object`, …) | ✅ | Dieselbe Komponentenauflösung wie Top-Level-Felder; `object`-Unterfelder können sich selbst rekursiv verschachteln |
| `required` / `validate` | ✅ | Wird pro Unterfeld ausgewertet; bei `distribution-editor` pro Array-Element |
| `readonly` | ✅ | Unterfeld wird angezeigt, ist aber nicht änderbar |
| `visible` / `visibleIf` | ✅ | `visibleIf` wird gegen das **Unterobjekt selbst** ausgewertet (Geschwister-Unterfelder), nicht gegen die gesamten Top-Level-Formulardaten |
| `multiple` (wiederholbar) | ✅ | Rendert über `RepeatableField`, identisch zu Top-Level-Feldern |
| `multiline` (bei `langstring`) | ✅ | |
| `optionsSource` / `optionsSourceFallback` | ✅ | Wird beim Konfigurations-Laden automatisch aufgelöst, wie bei Top-Level-Feldern |
| `transform` / `transformOptions` | ✅ | |
| `compute` / `generate` | ❌ | Nicht für Unterfelder verfügbar — beide referenzieren globale Formulardaten, was für ein einzelnes Unterobjekt/-array-Element nicht eindeutig ist |

Fehleranzeige: Unterfeld-Validierungsfehler erscheinen direkt unter dem jeweiligen Unterfeld (wie bei Top-Level-Feldern) und zusätzlich als zusammengefasste Meldung am übergeordneten Feld. Im Wizard-Modus richtet sich die Sichtbarkeit dieser Fehler nach demselben `showErrors`-Zustand wie beim aktuellen Schritt (Fehler erscheinen erst nach einem Versuch, weiterzugehen).

---

## `contentLangs` – Inhaltssprachen für `langstring`-Felder

Felder vom Typ `langstring` zeigen standardmäßig Eingaben für `de` und `en`. Über `contentLangs` können beliebige Sprachkürzel (BCP-47) konfiguriert werden:

```json
"dct:title": {
  "type": "langstring",
  "contentLangs": ["de", "en", "fr"],
  "label": { "de": "Titel", "en": "Title" }
}
```

---

## `multiline` – Mehrzeilige Eingabe für `langstring`-Felder

Felder vom Typ `langstring` rendern standardmäßig ein einzeiliges `<input>` pro Sprache. Mit `multiline: true` wird stattdessen ein `<textarea>` verwendet — sinnvoll für Felder wie `dct:description`:

```json
"dct:description": {
  "type": "langstring",
  "multiline": true,
  "rows": 4,
  "label": { "de": "Beschreibung", "en": "Description" }
}
```

| Eigenschaft | Typ | Standard | Beschreibung |
|---|---|---|---|
| `multiline` | boolean | `false` | Rendert ein `<textarea>` statt `<input type="text">` |
| `rows` | number | `4` | Sichtbare Zeilenzahl des `<textarea>` |

**Wichtig:** Ob ein `langstring`-Feld einzeln (`LangStringField`) oder wiederholbar (`RepeatableField` → `LangStringItem`) gerendert wird, hängt von `field.multiple` ab — bei fehlendem `sh:maxCount` in der SHACL-Shape setzt `SHACLParser` `multiple: true` (siehe [SHACL-Integration](#shacl-integration)). `dct:title` und `dct:description` sind in allen eingebauten Standards unbegrenzt und laufen daher über `RepeatableField`. `multiline` und `rows` werden in **beiden** Rendering-Pfaden ausgewertet — die Konfiguration ist unabhängig davon, ob das Feld wiederholbar ist.

Im `OntoViewer` sorgt `LangStringView` zusätzlich für `white-space: pre-wrap`, damit mehrzeilige Werte auch in der Leseansicht mit Zeilenumbrüchen dargestellt werden.
