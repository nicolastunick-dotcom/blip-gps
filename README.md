# Blip

GPS néon en application web (PWA). Toute l'app tient dans `index.html`.

## Mettre en ligne
1. `npm test` : les 9 parcours clés doivent être au vert.
2. Mettre à jour `version.txt` **et** la constante `APP_VER` dans `index.html` (même valeur) : les téléphones se rechargent tout seuls.
3. Pousser sur `main` (GitHub Pages).

## Tests
```
npm install
npx playwright install chromium
npm test
```
Les tests simulent le GPS, l'itinéraire, la recherche et le serveur (faux Supabase dans `tests/fake-supabase.mjs`) :
ouverture, recherche → GO → guidage, recalcul hors route, panne du serveur d'itinéraire, refus du GPS,
convoi à deux téléphones, lien d'invitation en mode invité, écran Premium et page légale.

## Dépendances embarquées
`vendor/maplibre-4.7.1/` : MapLibre GL JS 4.7.1 (licence BSD, voir `LICENSE.txt`).
