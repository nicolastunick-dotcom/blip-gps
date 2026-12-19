# Blip — passation entre sessions

À lire en début de session. À mettre à jour en fin de session (section « Dernière session » + « À faire »).

## Le projet
- App GPS web néon (PWA), un seul fichier `index.html` (script inline dans un bloc `{}` : les fonctions ne sont pas globales). MapLibre 4.7.1, polices Space Grotesk + Manrope.
- En ligne : GitHub Pages (`nicolastunick-dotcom/blip-gps`), on pousse directement sur `main`.
- Supabase : projet `afhdqtedjdghizlhsiqi`.
- Skill du projet : `.claude/skills/blip/SKILL.md` (détails techniques).

## Règles
- À chaque push : `version.txt` mis à jour ET la constante `APP_VER` dans `index.html` identique.
  `OLD=$(cat version.txt) && V=$(date +%s) && sed -i "s/APP_VER=\"$OLD\"/APP_VER=\"$V\"/" index.html && printf "%s" "$V" > version.txt`
- Tests : `npm test` (Playwright déjà installé, ne pas faire `npm install playwright`). `ONLY="texte"` pour un seul test, `SHOTS=dossier` pour des captures. Faux Supabase : `tests/fake-supabase.mjs`.
- Vérif syntaxe rapide : extraire le `<script>` et faire `new Function(js)`.
- Marketing : ne jamais dire que l'app est codée avec l'IA ; pas de lien/URL dans les vidéos pour l'instant ; aucune marque GTA/Rockstar.
- Jamais de clés secrètes dans le repo (ElevenLabs, Stripe `sk_`, `whsec_` → uniquement dans les secrets Supabase via le dashboard).
- Pas de changement destructif sur Supabase. Stripe : plus tard, ne pas toucher à l'argent.
- Le bac à sable n'atteint pas Overpass ni l'API Supabase ; OSRM, Nominatim, Valhalla OK.

## Ce qui existe (fait et poussé)
- Navigation, recherche avec raccourcis (carburant, parkings gratuits/payants…), historique, détection maison, péages, choix d'itinéraire.
- Convoi : rejoindre/créer en 1 clic sans compte, lien `?convoi=`, convois publics autour de moi, carte de fin + story à partager, relancer la sortie.
- Amis : lien ami `?ami=CODE` (tables `friend_codes`, fonctions `my_friend_code` / `add_friend_by_code`).
- Récompenses km (paliers 10 → 1000 km, peintures, cadres, véhicule Comète), stockées en local (`blip-km`).
- Photo de profil : avatars générés ou photo importée (bug corrigé : droit UPDATE sur la colonne `avatar`).
- Recherche de lieux : relais Overpass (plusieurs miroirs) + secours Nominatim si Overpass tombe.
- Story de fin de sortie (canvas 1080×1920) : tracé réel en perspective, stats, avatars, « Roulé avec Blip » en grand.
- Splash : logo qui s'ouvre, route néon dessinée en canvas (marche sur iPhone), la flèche roule puis l'écran s'ouvre en deux sur la carte.

## Dernière session (19/12/2026)
- Splash refait pour iPhone : route en canvas (l'ancienne 3D CSS était invisible sur Safari iOS).
- Bug de la bande rose en haut à la sortie du splash : le splash prenait la classe `.go` du bouton « Go » de l'app. Renommée en `spx`.
- 26/26 tests OK. Commit `50f7bd9`.
- Création de ce fichier HANDOFF.md + règle dans le skill Blip (lire au début, mettre à jour à la fin).

## À faire / en attente
- Nicolas doit tester le nouveau splash sur iPhone.
- Proposition en attente de sa réponse : mettre la carte néon (sombre) par défaut, garder la carte claire en option — la carte beige actuelle jure avec l'univers néon.
- Plus tard : nom de domaine, Stripe, app native (Capacitor) quand les convois ont du monde, km côté serveur pour un classement, cadres de récompense visibles par les amis.
- Conseil : arrêter d'empiler des fonctions, faire tester à de vrais utilisateurs (5 potes en convoi).
