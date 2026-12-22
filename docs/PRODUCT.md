# Product — wat de gebruiker wil

Bron: eerste briefing van de gebruiker (24 okt 2026) + 4 screenshots van zijn vorige trainingsapp
(profiel/dashboard, templates, template-preview "Maandag", actieve training).

## Kernwensen
1. **Templates** voor de trainingen van de week (bv. Maandag / Woensdag / Vrijdag).
2. Per template **oefeningen**; per oefening: aantal **sets**, **kg per set**, **reps per set**, en
   zichtbaar **wat er de vorige sessie is gedaan**.
3. **Training starten** vanuit een template; elke set afvinken met een **groen vinkje**.
4. **Rusttimer** tussen sets, instelbaar per oefening.
5. **Gewichtsadvies**: op basis van de vorige sessie een realistisch gewicht voor de volgende keer
   (bv. bench 4×50 kg gehaald → 52.5 kg). Zie TRAINING_PRINCIPLES.md.
6. **Profiel**: aantal trainingen per week, progressie per oefening.
7. **Lichaam**: lichaamsgewicht bijhouden + omtrekmaten (biceps, onderarm, bovenbeen, kuit … **links en
   rechts** apart).
8. **Data blijft bewaard** bij opnieuw openen.
9. **Telefoonvriendelijk** (primair gebruik op iPhone), testen kan op laptop via een link.
10. "Beter en passend bij mij" dan een standaard trainingsapp.

## Wat deze app extra doet
- Gewichtsadvies per oefening met uitleg (↑ verhogen / = vasthouden / ↓ deload), automatisch ingevuld.
- Gratis charts: e1RM-, max-gewicht- en volumeprogressie per oefening.
- "Volgende training" = vaste volgorde: de template die in je lijst ná je laatst gedane training komt (rond, na de laatste
  weer de eerste). Een overgeslagen training dringt dus niet voor. Volgorde aanpassen: ⋯-menu → Omhoog/Omlaag.
- Weekstrip op het startscherm (welke dagen getraind, doel per week, streak).
- Lichaamsmaten links/rechts met verschil t.o.v. vorige meting.
- Records (PR's) automatisch gedetecteerd na elke training.

## Gamification (okt 2026)
Hele app in Pokémon FireRed-stijl. Elke spiergroep heeft een eigen origineel monster dat EXP krijgt voor
sets, gehaalde oefeningen, trainingen, PR's en het weekdoel, levelt en evolueert op Lv16/36.
Details: GAME_DESIGN.md.

## Schermen (tabbar, 4 tabs sinds dec 2026)
Eigen indeling, bewust anders dan andere trainingsapps: één oefening per scherm ("gevecht"), een dagboek met
kalender en de oefeningen in een spierboek per monster.

| Tab | Inhoud |
|---|---|
| Team | Trainerkaart, party van 6 monsters (2 kolommen); tik = **spierboek** van die spiergroep (sets/week vs groeizone, oefeningen met advies, link naar alle oefeningen `#/exercises` en het monster). Bovenaan trainerkaart; daaronder stats, trainingen per week, sets per spiergroep, badges, instellingen |
| Train | **Vandaag**: week als route (vakjes per dag), grote kaart met de volgende training (spiergroepen, Start), "Let op vandaag"-meldingen, andere trainingen in volgorde van de rij + lege training |
| Dagboek | **Kalender**: maandkalender gekleurd naar volume; tik op een dag = verhaal (EXP per monster, level-ups, records) + link naar alle sets; lijst van de maand. **Progressie** (`#/progress`): per oefening Max kg / Volume / e1RM als grafiek (tik op een punt = waarde) |
| Lichaam | Gewicht (chart, BMI, vetpercentage, trendtip) · Maten (L/R-tabel, verloop, tip over verschil links/rechts) · Voeding |

Actieve training ("gevecht"): klok, voortgang, bladeren tussen oefeningen (pijltjes, swipe, lijst onderaan),
monster van de spiergroep met EXP-balk, advies-chip (tik = vorige keer), set-vakjes (tik = set kiezen, + = set
erbij), grote −/+ stappers voor kg en reps, één grote knop "Set n klaar" → RIR-vraag en trainerstekst, rusttimer-balk
(−15/+15/overslaan; op dit scherm één smalle regel). "Vorige keer" staat altijd onder het advies. De oefening op het
scherm staat in `active.cur` en overleeft herladen.

**Schijvencalculator** (`js/views/plates.js`): bij barbell- en Smith-oefeningen is het "KG"-label naast de gewichtstapper
een knop; die toont per kant welke schijven erop moeten (25/20/15/10/5/2,5/1,25), met een plaatje van de stang. Stang
20/15/10 kg of geen, onthouden per oefening (`settings.barKg`). Kan het gewicht niet precies, dan staat erbij hoeveel het afwijkt.

Sets bewerken buiten de training (template, afgeronde training) en de detailpagina gebruiken **settegels**
(`js/views/set-tiles.js`): één vakje per set "kg × reps", tik = bewerkvenster met −/+ stappers, warming-up en verwijderen.

**Trainersmeldingen** (`js/trends.js`): een oefening die 3 sessies op rij achteruitgaat (≥3% e1RM) of 4 sessies stilstaat
krijgt een melding met advies. Vergelijken gebeurt op de geschatte 1RM van de beste set (eerlijk bij andere kg/reps), maar de
tekst toont de echte beste sets ("van 100 kg × 8 naar 95 kg × 6"); de gebruiker test zijn 1RM nooit. Een sessie met een set op
RIR 3+ (bewust licht) telt niet als achteruit. Alle meldingen staan bij Dagboek → Progressie; op Vandaag alleen die van de volgende training.

**Samenvatting na je training** (`js/compare.js`, `showSummary` in `js/views/active.js`): per oefening de beste set tegenover de
vorige keer dat je hem deed, in echte kg en reps (nooit e1RM), plus de sets per spiergroep van deze week en één trainerstip.
- ▲ beter: hogere geschatte 1RM, een record, of zwaarder met de doel-reps gehaald (ook als dat minder reps zijn dan vorige keer:
  dat is juist double progression). Zelfde beste set: de andere sets beslissen (meer reps, zwaarder of een extra set).
- = gelijk: zelfde sets, verschil ≤ 1%, of zelfde beste set met minder sets.
- ▼ minder. ~ bewust lichter: het advies was lichter (deload) of een set had RIR 3+. ★ eerste keer.

**Bijsturen, lichte week en schema** (regels: TRAINING_PRINCIPLES.md): na een set kan de trainer de volgende sets zwaarder of lichter
voorstellen ("Pas aan"); op Vandaag plan je een lichte week (of de trainer stelt hem voor); op Team zet "Voeg 2 sets toe" sets in je template.

Badges staan als rij medailles in de trainerkaart (Team).

## Status
- v0.1 (24 okt 2026): alle bovenstaande features werken lokaal (localStorage). Nog geen cloud-sync.

## Voeding (tab Lichaam → Voeding)
Eten loggen per dag in Ontbijt/Lunch/Diner/Snacks: barcode scannen (camera) of intypen, zoeken in Open Food Facts,
Recent/Mijn producten, zelf een product toevoegen. Dagtotaal vs. doel (kcal, eiwit, koolhydraten, vet) met trainerstip,
kopieer een maaltijd van gisteren. Doel instellen (lichaamsgegevens + aankomen/houden/afvallen) en een wekelijks slim
caloriedoel op basis van inname en gewichtstrend. Foto-herkenning met AI is bewust (nog) niet gebouwd.

Vaste maaltijden: een maaltijdblok met 2+ producten opslaan ("Opslaan als vaste maaltijd") en op de toevoegpagina met
één tik helemaal toevoegen. Eiwitdoel gehaald = +10 EXP. voor het hele team, en een Eiwit-badge voor 7 dagen op rij.

BMI-kaart (Lichaam → Gewicht & maten): laatste weging / lengte² (`profile.body.heightCm`, ook in te vullen via "Lengte"), WHO-schaal
(18,5 · 25 · 30) en taille/lengte-ratio als er een taillemeting is (< 0,5 = gezond). Met uitleg dat BMI spieren niet van vet onderscheidt.
