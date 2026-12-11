# Integration als Library – OntoForm

OntoForm kann als wiederverwendbare Komponentenbibliothek in beliebige Vue-3-Anwendungen eingebunden werden. Die Library exportiert Komponenten, Services und Hilfsfunktionen; die einbettende Anwendung stellt Assets (SHACL, UI-Config, Vokabulare) unter einer konfigurierbaren Basis-URL bereit.

---

## 1. Installation / Setup

Entweder über die konfigurierte private Registry (`publishConfig.registry` in `package.json`), als lokaler Pfad, oder als Git-Abhängigkeit:

```bash
# Registry
npm install @reicharm/onto-form

# lokaler Pfad
npm install ../onto-form

# Git-Abhängigkeit
npm install git+https://github.com/reicharm/onto-form.git
```

CSS importieren (einmalig in `main.js` oder `main.ts`):

```js
import '@reicharm/onto-form/style.css'
```

### Build-Voraussetzung: Vite

Das Repository committet **kein** fertig gebautes `dist/`-Verzeichnis. Stattdessen baut das `prepare`-npm-Skript (`vite build --mode lib`) die Library automatisch:

| Installationsweg | Wann wird gebaut | Voraussetzung |
|---|---|---|
| Git-Abhängigkeit (`npm install git+...`) | Automatisch bei `npm install` im Host-Projekt, über das `prepare`-Skript | **Vite** (`vite`, `@vitejs/plugin-vue`) — als `devDependencies` von OntoForm deklariert. npm installiert bei Git-Abhängigkeiten auch deren `devDependencies`, damit `prepare` funktioniert; im Host-Projekt selbst muss nichts zusätzlich installiert werden |
| Registry (`npm install @reicharm/onto-form`) | Bereits vor der Veröffentlichung, über `prepublishOnly` | Keine — der Host bekommt ein fertig gebautes `dist/` im Paket-Tarball |
| Lokaler Pfad (`npm install ../onto-form`) | Automatisch bei `npm install`, über `prepare` (lokale Entwicklung des Pakets selbst) | Vite muss im OntoForm-Repo installiert sein (`npm install` dort einmal ausführen) |

`vite build --mode lib` (nicht `BUILD_LIB=1 vite build`) wird bewusst über Vites natives `--mode`-Flag statt einer Shell-gesetzten Umgebungsvariable gesteuert — die Zuweisungssyntax unterscheidet sich zwischen Shells (`FOO=1 cmd` unter bash/zsh vs. `set FOO=1&& cmd` unter Windows `cmd.exe`), und es gibt keinen Aufruf, der ohne Zusatzpaket (z. B. `cross-env`) auf beiden funktioniert. `--mode` ist plattformunabhängig.

### TypeScript

Das Paket liefert seine Typdeklarationen mit (`src/index.d.ts`, eingetragen unter `types` und im `exports`-Eintrag), sie funktionieren mit `moduleResolution` `Bundler`, `Node16` und `Node10`. Die Typen werden in den Tests mit dem echten TypeScript-Compiler gegen die hier dokumentierte Nutzung geprüft.

### Server-Side-Rendering (Nuxt, Vite-SSR)

Die Library lässt sich ohne `window`/`document` importieren und serverseitig rendern. Die Kartenfelder laden Leaflet erst im Browser (nach dem Mounten); auf dem Server erscheint an ihrer Stelle nur der leere Kartenrahmen. `RDFExporter`, `RDFImporter` (JSON-LD, Turtle) und `FormConfigResolver` laufen auch in reinem Node; `RDFImporter.fromRDFXML` braucht einen `DOMParser`.

### Verwendungsmuster

**a) Plugin** – registriert `<MetadataForm>` global:

```js
import { OntoFormPlugin } from '@reicharm/onto-form'
app.use(OntoFormPlugin)
```

**b) Direktimport** – Komponente wird lokal importiert:

```js
import { MetadataForm } from '@reicharm/onto-form'
```

---

## 2. Minimales Beispiel

`main.js`:

```js
import { createApp } from 'vue'
import App from './App.vue'
import { OntoFormPlugin, configure } from '@reicharm/onto-form'
import '@reicharm/onto-form/style.css'

configure({
  assetsBaseUrl: '/ontoform-assets/'
})

const app = createApp(App)
app.use(OntoFormPlugin)
app.mount('#app')
```

`App.vue`:

```vue
<template>
  <MetadataForm
    v-if="formConfig"
    v-model="formData"
    :config="formConfig"
    :lang="'de'"
    :wizard="true"
  />
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { FormConfigResolver } from '@reicharm/onto-form'

const formConfig = ref(null)
const formData = ref({})

onMounted(async () => {
  formConfig.value = await new FormConfigResolver().resolve('dcat-ap-at')
})
</script>
```

---

## 3. configure() – alle Optionen

`configure()` muss **vor** `app.mount()` aufgerufen werden.

```js
configure({
  assetsBaseUrl: '/meine-assets/',   // Basis-URL für SHACL, UI-Config, Vokabulare
  extend: {                          // optional – eigene Erweiterungsfunktionen
    validators:  { … },              // (value, lang) => string[]
    computes:    { … },              // (formData, lang, fieldId) => value | undefined
    transforms:  { … },              // { display(stored, opts), encode(display, opts, stored) }
    visibility:  { … }               // (formData) => boolean
  }
})
```

Ein fehlender abschließender `/` bei `assetsBaseUrl` wird ergänzt (`'/assets'` und `'/assets/'` sind gleichwertig); absolute URLs (`https://cdn.example.com/onto/`) sind erlaubt. Der Resolver hängt die Pfade `shacl/`, `config/` und `vocabularies/` direkt an diese URL. Die Einstellung gilt global für die gesamte Seite, nicht pro Komponenteninstanz.

Die Funktionen unter `extend` sind registriert, sobald `configure()` zurückkehrt — ein sofort folgendes `app.mount()` sieht sie also schon beim ersten Rendern.

Details zu `extend` siehe [extending.md](./extending.md).

**Auto-Fill (Compute/Generate):** `MetadataForm.handleExport()` wendet vor dem `export`-Event `applyComputes(config, modelValue, lang)` an — asynchron, für **alle** Felder, auch versteckte (`"visible": false`), da `visible` nur das Rendering beeinflusst, nie die Daten. Hat sich etwas geändert, emittiert `MetadataForm` vorher `update:modelValue`, sodass die Host-App das `export`-Event immer mit dem vollständigen Datenstand erhält. Für eigene Datenflüsse (ohne den `MetadataForm`-Export-Button) können Host-Apps `applyComputes(config, formData, lang)` direkt importieren und vor der Serialisierung selbst aufrufen.

---

## 4. Asset-Struktur

Die einbettende Anwendung muss folgende Dateien unter `assetsBaseUrl` bereitstellen:

```
<assetsBaseUrl>/
  shacl/
    <standard-id>.ttl          SHACL-Shape für den jeweiligen Standard
  config/
    ui-config.<standard-id>.json   UI-Konfiguration für den Standard
  vocabularies/
    file-format.json           (optional) Formatoptionen für Distributionen
    <eigenes-vokabular>.json   (optional) weitere Vokabulare
```

Beispiel für `assetsBaseUrl: '/ontoform-assets/'`:

- SHACL: `/ontoform-assets/shacl/dcat-ap-at.ttl`
- UI-Config: `/ontoform-assets/config/ui-config.dcat-ap-at.json`
- Vokabular: `/ontoform-assets/vocabularies/file-format.json`

Die eingebauten Standards (`dcat-ap-at`, `dcat-ap-at-easy`, `dcat-ap-at-application`, `dcat-ap-at-catalogue`, `dcat-ap-3`, `geodcat`, `dzg`) liefern SHACL und UI-Config bereits mit; eigene Standards müssen vollständig als Assets bereitgestellt werden.

---

## 5. Eigene Standards definieren

OntoForm selbst hat keinen eingebauten Standard-Auswahl-Mechanismus — die einbettende Anwendung ruft `FormConfigResolver.resolve(standardId)` mit der gewünschten `standardId` auf; welcher Standard das ist, entscheidet ausschließlich die Host-Anwendung (z. B. über ein eigenes `<select>` oder eine Routen-Property).

`BUILTIN_STANDARDS` ist ein Array von `{ id, label }`-Objekten für die Standards, deren SHACL- und UI-Config-Dateien bereits im Paket enthalten sind — nützlich, um eine eigene Auswahl-UI zu befüllen:

```js
import { BUILTIN_STANDARDS, FormConfigResolver } from '@reicharm/onto-form'

// eigene Standards zu den eingebauten hinzufügen
const standards = [...BUILTIN_STANDARDS, { id: 'mein-standard', label: 'Mein Standard' }]
```

```vue
<template>
  <select v-model="selectedStandard">
    <option v-for="s in standards" :key="s.id" :value="s.id">{{ s.label }}</option>
  </select>
  <MetadataForm v-if="formConfig" v-model="formData" :config="formConfig" lang="de" />
</template>

<script setup>
import { ref, watch } from 'vue'
import { FormConfigResolver } from '@reicharm/onto-form'

const selectedStandard = ref('dcat-ap-at')
const formConfig = ref(null)
const formData = ref({})

watch(selectedStandard, async (id) => {
  formConfig.value = await new FormConfigResolver().resolve(id)
  formData.value = {}
}, { immediate: true })
</script>
```

Für einen eigenen Standard (`mein-standard`) müssen die Assets unter `assetsBaseUrl/shacl/mein-standard.ttl` und `assetsBaseUrl/config/ui-config.mein-standard.json` bereitgestellt werden.

---

## 6. Formulardaten lesen und schreiben

### v-model

`MetadataForm` unterstützt `v-model` (emittiert `update:modelValue`):

```vue
<MetadataForm v-model="formData" :config="formConfig" lang="de" />
```

`formData` ist ein flaches Objekt mit Feld-IDs als Schlüssel:

```js
const formData = ref({
  'dct:title': { de: 'Mein Datensatz', en: 'My Dataset' },
  'dct:identifier': 'https://example.org/dataset/1',
  'dcat:distribution': []
})
```

### RDF-Import

```js
import { RDFImporter } from '@reicharm/onto-form'

const importer = new RDFImporter()
const imported = await importer.fromTurtle(turtleText, formConfig)
// oder: fromJSONLD(), fromRDFXML()
formData.value = { ...formData.value, ...imported }
```

#### `fromJSONLD()` und `@graph`

`fromJSONLD()` akzeptiert sowohl ein einzelnes JSON-LD-Dokument als auch ein Dokument mit `@graph`-Array (mehrere Knoten in einer Datei, z. B. Export aus einem Triple-Store):

- Ist `@graph` ein Array, baut der Importer zunächst einen Index aller Knoten nach `@id` auf.
- Der Wurzelknoten wird gesucht, indem zuerst nach `@type` passend zu `config.rootClass` (Default `dcat:Dataset`, kompaktiert oder als volle IRI) gefiltert wird; gibt es keinen Treffer, wird ersatzweise der erste Knoten genommen, dessen Typ nicht `rdfs:Resource` ist; als letzter Fallback dient schlicht der erste Knoten im Graph.
- `{"@id": "..."}`-Referenzen auf andere Knoten im Graph werden rekursiv zu ihrem vollen Objekt aufgelöst (inline). Referenzen auf URIs außerhalb des Graphs bleiben als einfacher String-Wert erhalten (z. B. für `uri`-Felder).
- Fehlt `dct:identifier` im aufgelösten Formular, wird `@id` des Wurzelknotens als Fallback verwendet, sofern es eine gültige absolute URI ist (siehe `isURI()` in `rdfTypeUtils.js`).

### RDF-Export

```js
import { RDFExporter } from '@reicharm/onto-form'

const exporter = new RDFExporter()
const jsonld  = await exporter.toJSONLD(formData.value, formConfig)
const turtle  = await exporter.toTurtle(formData.value, formConfig)
const rdfxml  = await exporter.toRDFXML(formData.value, formConfig)
```

`formConfig` ist das Ergebnis von `FormConfigResolver.resolve()`. Der Exporter liest daraus alles, was er braucht: `rootClass` (Typ des Wurzelknotens), `prefixes` (die `@prefix`-Deklarationen des SHACL-Dokuments, z. B. `dzg:`) und `fields` (Feldkonfiguration — daraus kennt er den exakten XSD-Datentyp numerischer Felder wie `dcat:byteSize`, die als `"1"^^xsd:nonNegativeInteger` ausgegeben werden). **Übergeben Sie deshalb immer die aufgelöste Config** und nicht nur die Formulardaten bzw. einen `standard`-String: ohne `fields` werden Zahlen als untypisierte Literale exportiert, ohne `prefixes` fehlen die Namespace-Deklarationen eigener Profile.

Ruft man den Exporter ohne Feldmetadaten auf, gibt er einmalig eine Warnung in der Konsole aus (`[RDFExporter] No field metadata was passed …`), damit ein falscher Aufruf nicht unbemerkt als normaler, nur untypisierter Export durchgeht.

Gleichwertig ist die Positionsform `toTurtle(formData, standard, rootClass, prefixes, fields)` (so ruft `ExportPanel` den Exporter auf).

**Wie** ein einfacher Wert geschrieben wird (IRI oder Literal, welcher Datentyp), bestimmt in dieser Reihenfolge:

1. **Die SHACL-Shapes** – `formConfig.shapeConstraints`, vom `FormConfigResolver` aus derselben SHACL-Datei extrahiert, mit der z. B. auch der Server validiert. Für jeden Knoten (Datensatz, Kontaktstelle, Herausgeber, Distribution …) gelten die Shapes seiner Klasse (`rdf:type`, wie bei einem SHACL-Validator über `sh:targetClass`) und die per `sh:class`/`sh:node` (bzw. `sh:shape`) an der Eigenschaft referenzierten – inkl. wiederverwendbarer Werte-Shapes wie DCAT-APs `DateOrDateTimeDataType_Shape` und vererbter Shapes (`sh:node` auf Shape-Ebene).
   - `sh:nodeKind sh:IRI` → IRI; eine E-Mail-Adresse wird `mailto:…`, eine Telefonnummer `tel:…`
   - `sh:datatype` (auch Alternativen in `sh:or`) → Literal mit dem passenden Datentyp (`xsd:date` vs. `xsd:dateTime` nach Wert; ist nur `xsd:dateTime` erlaubt, wird ein reines Datum zu `…T00:00:00`)
   - `sh:nodeKind sh:Literal` ohne Datentyp → Literal, Datentyp ggf. aus dem Feldtyp
   - `sh:BlankNodeOrIRI` oder `sh:class` → IRI, wenn der Wert eine gültige IRI ist
2. **Der Feldtyp** aus `fields`, wo die Shapes nichts vorgeben:

| Feldtyp | Ausgabe |
| --- | --- |
| `text`, `textarea`, `langstring` | Literal (auch wenn der Text wie eine URL oder ein Datum aussieht) |
| `uri`, `select`, `multiselect`, `searchselect` | IRI; ein Wert, der keine gültige IRI ist (z. B. mit Leerzeichen), als Literal |
| `date` | `xsd:date` (`JJJJ-MM-TT`) bzw. `xsd:dateTime` (mit Uhrzeit) |
| `number` | Literal mit dem XSD-Datentyp des Felds |
| `map` | `geo:wktLiteral` für WKT, sonst wie `uri` |

3. **Ohne Shape-Vorgabe und Feldkonfiguration** wird der Typ wie bisher aus dem Wert abgeleitet – eine IRI mit Leerzeichen o. Ä. entsteht dabei nie.

Positionsform mit Shapes: `toTurtle(formData, standard, rootClass, prefixes, fields, shapeConstraints)`.

---

## 6a. Eigene Beschriftungen (`labels`-Prop)

`MetadataForm` (und `App`, das es durchreicht) akzeptiert eine `labels`-Prop, um einzelne UI-Texte zu überschreiben, ohne die gesamte Komponente neu zu bauen:

```vue
<MetadataForm
  v-model="formData"
  :config="formConfig"
  lang="de"
  :labels="{
    validate: 'Prüfen',
    validateAriaLabel: 'Validierung starten',
    export: { de: 'Exportieren', en: 'Export' }
  }"
/>
```

- Jeder Schlüssel kann entweder ein einfacher String (für beide Sprachen) oder ein `{ de, en }`-Objekt sein.
- Fehlt ein Schlüssel in `labels`, wird der eingebaute Default für die aktuelle Sprache verwendet.
- Bekannte Schlüssel: `validate`, `validateAriaLabel`, `export`, `exportDraft`. Weitere können bei Bedarf in `MetadataForm.vue` (Funktion `label()`) ergänzt werden.

## 6b. Zweiter Absende-Button (`draftAction`-Prop)

Mit `draft-action` zeigt `MetadataForm` neben dem Export-Button einen zweiten Button (Default „Als Entwurf speichern“, Label-Schlüssel `exportDraft`). Beide sind nur bei gültigem Formular aktiv und lösen dasselbe `export`-Event aus – mit `{ draft: true }` bzw. `{ draft: false }`, damit die einbettende Anwendung z. B. zwischen „nicht öffentlich speichern“ und „veröffentlichen“ unterscheiden kann:

```vue
<MetadataForm
  v-model="formData"
  :config="formConfig"
  draft-action
  :labels="{ export: 'Datensatz veröffentlichen' }"
  @export="({ draft }) => save({ public: !draft })"
/>
```

Ohne `draft-action` gibt es nur den Export-Button; `export` liefert dann immer `{ draft: false }`.

---

## 7. CSS-Theming

Alle OntoForm-Komponentenstile sind auf die jeweilige Komponente gescoped (Vue `<style scoped>`) und wirken nicht auf Elemente außerhalb von OntoForm. `@reicharm/onto-form/style.css` definiert zusätzlich die Standardwerte aller CSS Custom Properties auf `:root` (siehe Tabelle unten) — das sind reine Variablendefinitionen ohne Element-Selektoren, sie verändern also nichts an bestehenden Elementen der Host-Anwendung, solange diese die Variablennamen nicht selbst verwendet. `@reicharm/onto-form/style.css` enthält **keine** globalen Resets oder `body`-Regeln — diese sind ausschließlich Teil der eigenständigen Demo-App (`main.js`) und werden beim Bibliotheks-Build nicht mit ausgeliefert.

CSS Custom Properties können in der einbettenden Anwendung überschrieben werden — entweder global (überschreibt den `:root`-Standardwert) oder gescoped auf `.ontoform`:

```css
.ontoform {
  --color-primary:       #005ea2;
  --color-primary-dark:  #003d6e;
  --radius-sm:           2px;
}
```

### Verfügbare CSS-Variablen

| Gruppe | Variable |
|---|---|
| Primärfarbe | `--color-primary`, `--color-primary-dark`, `--color-primary-light`, `--color-primary-bg` |
| Fehlerfarbe | `--color-error`, `--color-error-dark`, `--color-error-bg` |
| Text | `--color-text`, `--color-text-muted`, `--color-text-subtle` |
| Flächen | `--color-surface`, `--color-surface-alt`, `--color-border` |
| Fokus | `--focus-ring` |
| Radien | `--radius-sm`, `--radius-md`, `--radius-lg` |
| Schatten | `--shadow-card` |
| Schriftgrößen | `--font-size-sm`, `--font-size-label`, `--font-size-base`, `--font-size-heading` |

Die Standardwerte sind in `src/styles/theme.css` definiert.

---

## 8. Sicherheitshinweis (Auth)

OntoForm verwaltet keine Zugangsdaten. Für den Datei-Upload an externe APIs registriert die einbettende Anwendung einen Auth-Provider:

```js
import { FileUploader } from '@reicharm/onto-form'

FileUploader.setAuthProvider(async (config) => ({
  Authorization: `Bearer ${myAuthStore.getToken()}`
}))
```

Die Funktion wird vor jedem Upload aufgerufen; ihr Rückgabewert wird mit den statischen Header-Konfigurationen gemergt. Zugangsdaten werden ausschließlich im Arbeitsspeicher der Seite gehalten und nicht persistiert. Mit `FileUploader.setAuthProvider(null)` wird der Hook wieder entfernt.

### Fremde Dokumente anzeigen

Importierte oder von Dritten geladene RDF-Dokumente (`OntoViewer` mit `dataUrl`, `ImportPanel`) können beliebige Werte enthalten. OntoForm behandelt sie als Text: Werte werden nie als HTML interpretiert, und nur `http(s):`- und `mailto:`-Adressen werden zu Links — `javascript:`- oder `data:`-Werte erscheinen als reiner Text. Der Export schreibt jeden Wert so, dass das Dokument gültig bleibt (Steuerzeichen, ungültige Sprach-Tags und unzulässige IRI-Zeichen können es nicht brechen). Zusätzlich sollte die Host-Anwendung eine Content-Security-Policy setzen.

---

## 9. Build (für Library-Maintainer)

Dieser Abschnitt gilt für Entwickler der Library, nicht für einbettende Anwendungen.

```bash
# SPA-Build (Entwicklung / Vorschau)
npm run build

# Library-Build (erzeugt dist/ mit ESM- und CJS-Bundles)
npm run build:lib
```

`npm run build:lib` erzeugt `dist/onto-form.es.js` (ESM), `dist/onto-form.umd.cjs` (CommonJS/UMD) und `dist/onto-form.css`. Diese Dateien werden beim npm-Publish ausgeliefert.
