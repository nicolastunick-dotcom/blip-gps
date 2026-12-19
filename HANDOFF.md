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
- Tests : `npm test` (Playwright déjà installé, ne pas faire `npm install playwright`). `ONLY="texte"` pour un seul test, `SHOTS=dossier` pour des captures, `PORT=` pour lancer deux suites en parallèle. Faux Supabase : `tests/fake-supabase.mjs`.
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
- Carte néon par défaut (Jour / Satellite / Auto en option). Migration unique `blip-map2` : les anciens « Auto » passent en Néon.
- Accueil 1re ouverture : bulle au centre (Continuer / Passer) puis tuto en 10 bulles qui éclairent chaque bouton (`TOUR` dans index.html, `#tour`). « Revoir le tuto » dans Paramètres > Compte.
- Splash : logo qui s'ouvre, route néon dessinée en canvas (marche sur iPhone), la flèche roule puis l'écran s'ouvre en deux sur la carte.

## Dernière session (19/12/2026, 3e)
- Carte néon par défaut ; accueil + tuto en bulles (11 étapes, dont le micro Lucia et « Mets Blip sur ton écran d'accueil » avec les gestes iPhone/Android). Paramètres > Revoir le tuto.
- **Panneau admin** : `admin.html` + `admin.js`, lien dans Paramètres visible pour l'admin seulement. Connexion + code à 6 chiffres (TOTP, appli Mots de passe de l'iPhone) obligatoire : toutes les fonctions SQL `admin_*` exigent `aal2` et `private.admins`. On y gère Premium offert, blocages (24 h / 7 j / définitif, avec motif), convois, signalements, journal. Migration `admin_panel` (ajouts seulement).
- Bug TOTP corrigé : la clé en attente est gardée au rechargement (avant, chaque rechargement en créait une nouvelle).
- Lucia : destinations lointaines (ex. Amsterdam). Lieu introuvable mais ville connue → centre-ville, et elle le dit. « Quartier rouge » n'existe pas sur la carte (c'est « de Wallen » / « red light district »).
- Code rangé par 3 agents : sommaire du JS, CSS raccourci (693 → 508 lignes, rendu identique), tests en sections avec helpers, README réécrit. Skill `ponytail` installé.
- **Talkie-walkie des convois** : bouton rond cyan en bas à gauche (en face du micro de Lucia), visible seulement dans un convoi. On reste appuyé pour parler, on relâche pour envoyer. Le mains libres de Lucia est mis en pause pendant ce temps (il gardait le micro → « micro refusé » à tort). Message vocal de 15 s maximum envoyé sur le canal privé du convoi (réservé aux membres par les règles Supabase déjà en place), sans aucun stockage. La musique baisse pendant la lecture (mode audio « transient »). Pas encore testé sur un vrai iPhone.
- Talkie, bug iPhone « Micro occupé » : l'audio était en mode « annonce » (transient), où iOS interdit le micro. On passe en mode micro AVANT de le demander, avec un 2e essai.
- Lucia : une vraie ville au nom exact (Amsterdam) bat un hameau/bar homonyme tout près (bug vu : « Amsterdam » à 53 km dans l'Aisne).
- 32/32 tests (« Voix : lieux » reste parfois instable : le relancer seul).

## À faire / en attente
- Nicolas : tester le talkie à deux iPhones (le son arrive-t-il, la musique baisse-t-elle, message pas « trop long » à 15 s).
- Nicolas : activer le code admin sur iPhone (supprimer les anciennes entrées « Blip » dans Mots de passe), tester le panneau, le tuto et Lucia vers une ville lointaine.
- Plus tard : nom de domaine, Stripe, app native (Capacitor) quand les convois ont du monde, km côté serveur pour un classement, cadres de récompense visibles par les amis.
- Conseil : arrêter d'empiler des fonctions, faire tester à de vrais utilisateurs (5 potes en convoi).
