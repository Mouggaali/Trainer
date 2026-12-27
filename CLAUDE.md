# Trainer — persoonlijke krachttrainings-app

Mobiele web-app (PWA) om trainingen bij te houden en spiermassa op te bouwen, persoonlijk en
slim: de app doet gewichtsadvies per set voor de volgende sessie. Claude fungeert in dit project ook als **persoonlijke trainer** van de gebruiker.

## Rol van Claude
- Bouw en onderhoud de app (code, design, data).
- Denk mee als trainer gericht op **hypertrofie** (spiermassa): progressieve overbelasting, voldoende
  volume, realistische gewichtsstappen. Zie [docs/TRAINING_PRINCIPLES.md](docs/TRAINING_PRINCIPLES.md).
- Communiceer in het **Nederlands**. UI-teksten zijn Nederlands; oefeningnamen blijven Engels
  (bv. "Bench Press (Barbell)").

## Context-documenten (lees deze eerst bij nieuw werk)
| Bestand | Inhoud |
|---|---|
| [docs/PRODUCT.md](docs/PRODUCT.md) | Wensen van de gebruiker, features, schermen, wat er al af is |
| [docs/TRAINING_PRINCIPLES.md](docs/TRAINING_PRINCIPLES.md) | Trainersfilosofie + exacte regels van het gewichtsadvies |
| [docs/DATA_MODEL.md](docs/DATA_MODEL.md) | Vorm van alle opgeslagen data (localStorage-schema) |
| [docs/DATABASE_SETUP.md](docs/DATABASE_SETUP.md) | Stappenplan voor cloud-database (Supabase) + hosting voor de telefoon |
| `docs/USER_PROFILE.md` | Wat we weten over de gebruiker en het huidige schema. Persoonlijk: staat in `.gitignore`, alleen lokaal, nooit committen |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Volgende stappen en ideeën |
| [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md) | FireRed-stijl, monsters per spiergroep, XP-regels en levelcurve |

## Tech stack
- **Geen build-stap**: vanilla JavaScript (ES modules), HTML, CSS. Openen = draaien.
- **Opslag**: `localStorage` (key `trainer.v1`) via `js/store.js`, gespiegeld naar Supabase
  (`public.app_state`, één JSON-rij per gebruiker) door `js/sync.js`.
- **Secrets**: de gebruiker wil **geen keys in de GitHub-repo**. `.env` en `js/config.js` zijn gitignored;
  `tools/build-config.js` maakt `js/config.js` uit `.env` (lokaal) of uit repo secrets (GitHub Actions).
- **Login verplicht**: `gateState()` (`js/sync.js`) bepaalt in `render()` of de app of het inlogscherm
  (`js/views/login.js`) getoond wordt; opgeslagen sessie = app open (ook offline). Uitloggen wist lokale data.
- **Pushmeldingen** (einde rust): `js/push.js` schrijft `rest_timers`; pg_cron + Edge Function
  `supabase/functions/send-rest-push` versturen Web Push; `sw.js` toont hem. Setup: DATABASE_SETUP.md.
  Geheimen (`supabase/functions/.env`, `supabase/*.local.sql`) zijn gitignored.
- **Hosting**: GitHub Pages via `.github/workflows/deploy.yml` → https://mouggaali.github.io/Trainer/
- **iOS-strook onder de tabbalk**: opgelost met een bewuste `min-height` op `html`. Lees [docs/IOS_LAYOUT.md](docs/IOS_LAYOUT.md)
  voordat je iets aan paginahoogte, tabbalk of safe-area verandert.
- **Layout**: de pagina scrolt zelf nooit; `#view` is de scroller en de werk-/rustbalk + tabbalk zijn flex-kinderen
  eronder (`position: fixed` balken driften op iOS los van de scrollende pagina). Nieuwe overlays mogen wel fixed.
- **Geen CDN's**: supabase-js, de barcodescanner (+ `zxing_reader.wasm`) en de pixelfonts staan in `js/vendor/`, `fonts/`
  en `css/fonts.css`, gemaakt met `node tools/vendor.js` (versies bovenin dat script). Een **Content-Security-Policy**
  in `index.html` staat alleen eigen bestanden, `*.supabase.co` en Open Food Facts toe → geen inline scripts of
  `onsubmit=`-attributen (forms: `submit` wordt globaal tegengehouden in `js/app.js`). Nieuwe externe host = CSP aanpassen.
- **Delen met anderen**: `supabase/hardening.sql` (groottelimieten, max. 30 back-ups/5 pushabonnementen, policies
  `to authenticated` + `(select auth.uid())`), Edge Function `delete-account` (Instellingen → Account verwijderen),
  privacyverklaring `#/privacy` (ook zonder login). Aanmelden staat open; wachtwoord ≥ 8 tekens met letters en cijfers.
- **PWA**: `manifest.webmanifest` + `sw.js` (network-first) → installeerbaar op het beginscherm.
- **Charts**: eigen kleine SVG-charts in `js/charts.js` (geen libraries).
- **Dev-server**: `node server.js` → http://localhost:5173 (ook bereikbaar via LAN-IP voor de telefoon).

## Structuur
```
index.html            app-shell (view, tabbar, rest-timer, sheet, toast)
css/styles.css        alle styling (FireRed/GBA-thema, mobile-first)
js/app.js             router (hash), event-delegatie, ticker (rusttimer/klok), tabbar
js/store.js           state, opslag, seed-data, queries (exerciseSessions, allExercises, ...)
js/sync.js            Supabase login (e-mail + wachtwoord) + push/pull van de state
js/merge.js           samenvoegen van twee apparaten per onderdeel (3-way merge, gebruikt door sync.js)
js/sound.js           einde-rust-geluiden (zelf gesynthetiseerd, WAV via <audio>, iOS audioSession 'transient' = mengt met muziek)
js/push.js            Web Push: abonnement + rest_timers plannen/verplaatsen/annuleren
js/vendor/            zelf-gehoste libraries (supabase.js, barcode-detector.js, zxing_reader.wasm) — niet bewerken
js/config.js          GEGENEREERD, gitignored (Supabase URL + publishable key)
js/progression.js     gewichtsadvies-algoritme (recommend), bijsturen tijdens de training (adjustNext) + e1RM
js/stats.js           weekstatistieken, volume, streaks, records
js/coach.js           lichte week (plannen/voorstellen) + advise(): gewichtsadvies per oefening incl. lichte week — gebruik dit in views
js/volume.js          sets per spiergroep per week vs groeizone (10–20) + trainerstips + schemavoorstel (planProposal)
js/trends.js          trainersmeldingen: oefening gaat achteruit (3 sessies) of staat stil (4 sessies)
js/compare.js         samenvatting na training: per oefening beter/gelijk/minder dan vorige keer (echte sets)
js/nutrition.js       voedingsdoelen (Mifflin-St Jeor, macro's) + wekelijks slim caloriedoel
js/food-api.js        Open Food Facts (barcode/zoeken) + camerascanner (barcode-detector polyfill, lazy)
js/charts.js          barChart / lineChart (SVG)
js/ui.js              helpers: escape, formatters, iconen, sheets (bottom sheets), toast, actions-registry
js/exercise-library.js standaard oefeningen (naam, equipment, spiergroep, lower-body flag)
js/game/xp.js         monster-XP (afgeleid uit historie), levels, evoluties
js/game/monsters.js   18 originele pixel-monsters (24×24 grids → SVG)
js/game/badges.js     9 badges (afgeleid uit historie) + pixel-medailles
js/views/*.js         schermen (4 tabs): Team = profile (+team: party + spierboek), Train = templates (Vandaag) +
                      active (gevecht, 1 oefening per scherm), Dagboek = history (kalender), Lichaam = body (gewicht/maten) + food;
                      exercises (alle oefeningen, via Team), workout-edit, progress (Dagboek → Progressie),
                      set-tiles (settegels + bewerkvenster, gedeeld), plates (schijvencalculator)
server.js             statische dev-server zonder dependencies
sw.js                 service worker
```

## Conventies
- Views exporteren `render...()` die een HTML-string teruggeven, optioneel `mount...()` voor listeners.
- Interactie via **event-delegatie**: `data-action="naam"` (click) en `data-input="naam"` (change;
  met `data-live` ook bij elke toetsaanslag). Handlers registreren met `on({ naam: (el, e) => ... })`.
- State wijzigen alleen via `update(fn, { silent })`. Niet-silent → hele view her-rendert.
  Gebruik `silent: true` voor tekstinvoer zodat focus behouden blijft.
- Escape altijd gebruikersinvoer met `esc()` in templates.
- Gewichten in kg, getallen met punt (21.25). Invoer accepteert ook komma.
- Mobiel eerst: touch targets ≥ 44px, `inputmode` op numerieke velden, safe-area insets.
- Stijl = Pokémon FireRed (GBA): pixelfonts, witte panelen met pixelrand, geen officiële Pokémon-assets of
  -namen (de site is publiek). XP nooit opslaan, altijd afleiden (`js/game/xp.js`).

## Draaien
```bash
node tools/build-config.js   # eenmalig / na wijzigen van .env
node server.js
```
Open http://localhost:5173. Op de telefoon (zelfde wifi): het LAN-adres dat de server print.

## Testen
```bash
npm ci && npx playwright install webkit chromium   # eenmalig
npm test                                           # alle tests (iPhone/WebKit + desktop Chrome)
```
- Playwright-tests in `tests/` (`fixtures.js` = gedeelde setup): `js/config.js` wordt in tests vervangen (geen login-gate,
  geen echte Supabase), Open Food Facts gemockt met vaste producten, en elke test faalt bij console-fouten of
  CSP-overtredingen. Seed-data via `test.use({ seed: seedState({...}) })`.
- Eén bestand testen: `npx playwright test workout.spec.js --project=desktop`. Draai de projecten `desktop` en `iphone` lokaal
  **na elkaar**: tegelijk lopen pagina's vast bij het laden en mislukken tests zonder echte fout.
- GitHub Actions draait de tests vóór elke deploy (`needs: test`); faalt er één, dan blijft de vorige versie live.
- `tests/layout.spec.js` controleert dat niets buiten zijn vak steekt (320/375/393px, lange namen, grote getallen). Nieuw scherm of
  venster → daar toevoegen. Vermijd `white-space: nowrap` op tekst van wisselende lengte.
- Na een nieuwe feature: test toevoegen in `tests/`. npm is alleen voor tests — de app zelf heeft geen build-stap.

## Belangrijk
- Bestaande gebruikersdata nooit breken: bij schemawijzigingen `version` ophogen en een migratie in
  `store.js` → `migrate()` toevoegen.
- **De repository is openbaar.** Geen persoonlijke gegevens in code, docs, tests of startdata: geen echte gewichten, trainingsdagen
  of lichaamsmaten van de gebruiker. Die horen alleen in `docs/USER_PROFILE.md` (lokaal). Startschema's heten Training A, B en C.
- Een push naar `main` zet de app live na de tests. Push alleen als de gebruiker erom vraagt.
- Data staat lokaal (offline-first) én in Supabase. Export/import (Instellingen) is een extra back-up.
