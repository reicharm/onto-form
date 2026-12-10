# Testing

Das Projekt enthält Unit-Tests (Vitest) und End-to-End-Tests (Playwright).

## Unit-Tests (Vitest)

### Ausführen

```bash
# Alle Unit-Tests einmalig ausführen
npm test

# Tests im Watch-Modus (re-runs bei Dateiänderungen)
npm run test:watch
```

### Abgedeckte Module

| Datei | Getestetes Modul |
|-------|-----------------|
| `tests/unit/fieldValidators.test.js` | `src/config/fieldValidators.js` — `isURI`, `isURIList`, `isEmail`, `isDate`, `isWKTorGeoJSON` |
| `tests/unit/fieldComputes.test.js` | `src/config/fieldComputes.js` — `setTodayIfTitle`, `setTodayIfTitleAndEmpty`, `setToday`, `setLanguageFromUI`, `applyComputes` |
| `tests/unit/fieldTransforms.test.js` | `src/config/fieldTransforms.js` — `uriSuffix`, `stripPrefix`, `applyDisplay`, `applyEncode` |
| `tests/unit/fieldVisibility.test.js` | `src/config/fieldVisibility.js` — `ifHVDLegislation`, `evaluateVisibleIf` |
| `tests/unit/useValidation.test.js` | `src/composables/useValidation.js` — `validateField`, `validateForm` |
| `tests/unit/hasValue.test.js` | `src/composables/useValidation.js` — `hasValue` (alle Feldtypen) |
| `tests/unit/idGenerators.test.js` | `src/config/idGenerators.js` — UUID-v4, Nanoid |
| `tests/unit/RDFExporter.test.js` | `src/services/RDFExporter.js` — `toJSONLD`, `toTurtle`, `toRDFXML` |
| `tests/unit/RDFImporter.test.js` | `src/services/RDFImporter.js` — `fromJSONLD`, `fromTurtle` |
| `tests/unit/VocabularyLoader.test.js` | `src/services/VocabularyLoader.js` — `load`, alle Normalisierungsformate, Caching, Fallback |
| `tests/unit/SHACLParser.test.js` | `src/services/SHACLParser.js` — Feldtyp-Mapping, `multiple`/`required` aus `sh:maxCount`/`sh:minCount`, `sh:in`-Optionen |
| `tests/unit/SHACLValidationService.test.js` | `src/services/SHACLValidationService.js` — alle Constraints (`minCount`, `maxCount`, `nodeKind`, `datatype`, `pattern`, `minLength`, `maxLength`), Severity-Sortierung |
| `tests/unit/SuggestionsStore.test.js` | `src/services/SuggestionsStore.js` — save, get, remove, removeFor (cross-field), clear, userContext, label |
| `tests/unit/FileUploader.test.js` | `src/services/FileUploader.js` — POST/PUT-Strategien, Auth-Provider, Fehlerbehandlung |
| `tests/unit/SearchSelectField.test.js` | `src/components/fields/SearchSelectField.vue` — Öffnen/Schließen, Filterung, Tastaturnavigation, Clear |
| `tests/unit/profileSwitch.test.js` | `src/App.vue` — Profilwechsel mit `preserveData`, Initialisierung |
| `tests/unit/RDFRoundTrip.test.js` | Export → Import mit dem echten DZG-Profil in allen drei Formaten |
| `tests/unit/RDFRobustness.test.js` | Sonderzeichen, Steuerzeichen, Sprach-Tags, Datums-/URI-Heuristiken, Zahlen, ungültige Schlüssel, zirkuläre Daten, kaputte und feindliche Dokumente — Ausgaben werden mit unabhängigen Parsern (n3, DOMParser, jsonld) geprüft |

### Tests aus Sicht der Konsumenten

Da OntoForm vor allem in andere Projekte importiert wird, prüfen diese Tests die Schnittstelle, die ein Host tatsächlich sieht:

| Datei | Was sie absichert |
|-------|-------------------|
| `tests/unit/consumer.typeDeclarations.test.js` | `src/index.d.ts` wird mit dem echten TypeScript-Compiler gegen einen realistischen Konsumenten (`tests/consumer/consumer.fixture.ts`) kompiliert, Fehlgebrauch muss abgelehnt werden; Exporte, Props und Emits der Deklarationen müssen zur Laufzeit passen |
| `tests/unit/consumer.publicApi.test.js` | exakte Export-Liste von `src/index.js`, `OntoFormPlugin`, `suggestionsStore` |
| `tests/unit/consumer.ssr.test.js` | Import und Rendern ohne `window`/`document` (Nuxt, Vite-SSR) |
| `tests/unit/consumer.standards.test.js` | jeder mitgelieferte Standard (wird aus `public/config/` ermittelt): Konfigurations-Lint, Mounten, Export in drei Formaten mit unabhängigen Parsern, Round-Trip mit automatisch erzeugten Beispieldaten für jedes Feld; alle referenzierten Assets existieren |
| `tests/unit/consumer.hostConfig.test.js` | `configure()` (Basis-URL-Varianten, Erweiterungen vor dem ersten Render), Fehlerfälle des Resolvers |
| `tests/unit/consumer.embedding.test.js` | `MetadataForm`/Viewer wie ein Host sie nutzt: `v-model`, eingefrorene Daten, fehlende Config, Sprache, Export, mehrere Instanzen, feindliche Werte (XSS) |
| `tests/unit/consumer.components.test.js` | `StandardSelector`, `ValidationReport`, `ImportPanel`, `DistributionModal`, Aktionen des `ExportPanel` |
| `tests/unit/docs.test.js` | Doku-Beispiele: Paketname, importierte Namen, `configure()`-Optionen, `dist/`-Dateinamen, Links und Anker |

### Paket-Tests

```bash
npm run test:package
```

Baut die Library, packt sie mit `npm pack` und installiert den Tarball in ein temporäres Projekt unter `node_modules/@reicharm/onto-form` (`tests/package/`, Konfiguration `vitest.package.config.js`). Dort wird u. a. geprüft: Inhalt und Größe des Tarballs, Laden als ESM und als CommonJS in reinem Node (ohne DOM), Auflösung der Typen mit `moduleResolution` `Bundler`/`Node16`/`Node10`, ein Vite-Host-Build, dass das Stylesheet keine globalen Selektoren enthält und dass Leaflet nicht im Bundle steckt. Die Tests laufen separat von `npm test`, weil sie einen Build brauchen — vor einem Release ausführen.

### Konfiguration

`vitest.config.js` — Vitest mit jsdom-Umgebung und Vue-Plugin:

```js
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['tests/unit/**/*.test.js'],
    exclude: ['**/node_modules/**'],
  },
})
```

### Neue Tests schreiben

Tests liegen unter `tests/unit/`. Dateiname-Konvention: `<ModulName>.test.js`.

```js
import { describe, it, expect } from 'vitest'
import { myFunction } from '../services/MyService.js'

describe('myFunction', () => {
  it('does something expected', () => {
    expect(myFunction('input')).toBe('expected output')
  })
})
```

Für Tests mit `fetch` (z. B. VocabularyLoader) wird `global.fetch` mit `vi.fn()` gemockt:

```js
global.fetch = vi.fn().mockResolvedValue({
  ok: true,
  json: () => Promise.resolve(data)
})
```

---

## E2E-Tests (Playwright)

### Voraussetzungen

Playwright benötigt einen installierten Browser. Bei erstmaliger Einrichtung:

```bash
npx playwright install chromium
```

### Ausführen

```bash
# Dev-Server starten (in einem separaten Terminal)
npm run dev

# E2E-Tests ausführen
npm run test:e2e
```

Playwright startet den Dev-Server automatisch (konfiguriert in `playwright.config.js`), falls er nicht bereits läuft.

### Abgedeckte Szenarien

| Datei | Testszenario |
|-------|-------------|
| `e2e/wizard.spec.js` | Wizard-Navigation: Schritte vor/zurück, Pflichtfeld-Validierung pro Schritt, Zusammenfassung |
| `e2e/import.spec.js` | Import-Panel: Turtle-Import per Texteingabe, Fehlerbehandlung bei ungültigem RDF |
| `e2e/singlepage.spec.js` | Einzel-Seite: Umschalten zwischen Wizard und Einzel-Seite, Formular-Export |

### Konfiguration

`playwright.config.js`:

```js
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  use: {
    baseURL: 'http://localhost:5173',
    headless: true,
  },
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 30000,
  },
})
```

### Neue E2E-Tests schreiben

Tests liegen unter `tests/e2e/`. Dateiname-Konvention: `<Feature>.spec.js`.

```js
import { test, expect } from '@playwright/test'

test('my feature works', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('h1')).toBeVisible()
})
```

---

## Übersicht der npm-Skripte

| Skript | Befehl | Beschreibung |
|--------|--------|-------------|
| `npm test` | `vitest run` | Unit-Tests einmalig ausführen |
| `npm run test:watch` | `vitest` | Unit-Tests im Watch-Modus |
| `npm run test:e2e` | `playwright test` | E2E-Tests ausführen |
