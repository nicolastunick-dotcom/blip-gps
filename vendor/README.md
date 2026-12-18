# Librairies embarquées

Copiées ici pour ne plus dépendre d'un CDN tiers (sécurité : le code exécuté est celui du dépôt).
Bundles ESM non modifiés, générés avec esbuild depuis npm (`--bundle --format=esm --minify`).

| Fichier | Paquet npm | Licence |
|---|---|---|
| maplibre-4.7.1/ | maplibre-gl 4.7.1 | BSD-3-Clause |
| supabase-js-2.120.0.mjs | @supabase/supabase-js 2.120.0 | MIT |
| elevenlabs-client-1.39.0.mjs | @elevenlabs/client 1.39.0 (+ livekit-client) | MIT / Apache-2.0 |
| opening_hours-3.16.0.mjs | opening_hours 3.16.0 (+ i18next, suncalc) | LGPL-3.0-only (code source : https://github.com/opening-hours/opening_hours.js) |

Les mentions de licence d'origine sont conservées à la fin de chaque fichier.
Pour mettre à jour : `npm i <paquet>@<version> esbuild`, puis
`npx esbuild entree.js --bundle --format=esm --minify --platform=browser --target=es2020 --legal-comments=eof --outfile=vendor/<nom>.mjs`.
