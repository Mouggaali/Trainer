# Roadmap

## v0.1 — klaar (24 okt 2026)
- Templates, actieve training met afvinken, rusttimer, gewichtsadvies, geschiedenis, oefeningen,
  profiel-dashboard, lichaamsgewicht + maten L/R, export/import, PWA, lokale opslag.

## v0.3 — FireRed-stijl + monster-XP (okt 2026)
- Zie docs/GAME_DESIGN.md.

## Volgende
1. ~~Cloud-sync met Supabase~~ — gebouwd (js/sync.js).
2. ~~Hosting~~ — GitHub Pages via Actions; dashboard-stappen in DATABASE_SETUP.md.
3. Data uit een andere trainingsapp importeren (CSV-export).
4. ~~RPE/RIR per set + advies daarop afstemmen~~ — gebouwd, plus rep-bereik (double progression).
5. ~~Volume per spiergroep per week~~ — gebouwd: kaart "Sets per spiergroep" op de Team-tab (`js/volume.js`).
6. Superset-ondersteuning. ~~Notities per oefening~~ — gebouwd.
7. ~~Afgeronde trainingen achteraf bewerken~~ — gebouwd (`#/workout-edit/:id`).
8. ~~Push-notificatie bij einde rust~~ — gebouwd.
9. ~~Plate calculator~~ — gebouwd.
10. ~~Advies na een pauze, bijsturen tijdens de training, lichte week, schemavoorstel~~ — gebouwd (dec 2026).

## Voeding — vervolg
- Foto van je maaltijd met AI (Claude via Supabase Edge Function, API-sleutel als Supabase-secret; ~1–3 cent/foto).
- Opgeslagen maaltijden/recepten (meerdere producten in één keer).
- Als `foodLog` groot wordt: naar een eigen Supabase-tabel i.p.v. de ene `app_state`-rij.
