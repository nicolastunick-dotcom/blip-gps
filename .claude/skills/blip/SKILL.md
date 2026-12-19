---
name: blip
description: Tout le contexte du projet Blip (GPS web néon, PWA) et la façon de travailler de son fondateur. À utiliser dès qu'on parle de Blip, de l'app GPS, de Lucia, du Convoi, ou qu'on reprend/relance un projet d'app avec lui — pour ne rien avoir à réexpliquer.
---

# Blip — contexte et règles de travail

**Début de session : lire `HANDOFF.md` (racine du repo). Fin de session : le mettre à jour (dernière session + à faire), commit et push.**

## Comment me parler
- Français, ton familier, comme un grand frère : soutien, mais cash quand je pars dans une mauvaise direction (feature creep, dépense inutile, idée qui ne tient pas). Le dire franchement, une fois, avec une alternative.
- Je parle souvent en dictée vocale : phrases longues, fautes de transcription (« Noroto » = Norauto, « maquigny » = Macquigny). Comprendre l'intention, ne pas demander de reformuler.
- Je teste en vrai, en voiture. Quand je dis « ça bug », reproduire puis corriger, sans me noyer de questions.
- Récap final court : ce qui change pour moi, ce qui n'est pas fait, ce que je dois tester. Pas de jargon.

## Le projet
- **Blip** : GPS web néon (PWA), app en fichier unique `index.html` + `sw.js`, `manifest.json`, `legal.html`, `vendor/`.
- Repo GitHub `nicolastunick-dotcom/blip-gps`, en ligne sur `nicolastunick-dotcom.github.io/blip-gps` (GitHub Pages).
- Backend : Supabase projet `afhdqtedjdghizlhsiqi` (auth, amis, messages, convoi, signalements, edge functions `traffic` et voix Lucia via ElevenLabs).
- Fonctions : navigation + routes alternatives façon Waze, trait lumineux qui s'efface derrière, carte libre pendant le guidage + Recentrer, signalements, Amis / Messages / Convoi (séparés), lien d'invitation `?convoi=CODE`, assistante vocale Lucia (premium = voix ElevenLabs), recherche vocale de lieux/enseignes/lieux-dits, prix carburant (data.economie.gouv.fr), véhicules 3D colorables, raccourcis de recherche (parkings gratuits/payants, stations…), historique, détection maison, raccourci Siri `?dire=…`, Premium (Stripe pas encore branché), péages évités via Valhalla, avatars (48 générés + import photo), convoi en 1 clic sans compte, convois publics autour (opt-in chef, position ~500 m, demande validée par le chef), carte de fin à partager + relancer, récompenses au km (localStorage `blip-km`, x2 en convoi, paliers 10/50/100/250/500/1000 : peintures, cadres, Comète).
- Compte admin Premium : géré dans Supabase (ne jamais écrire l'adresse dans du code public).

## Règles absolues
- Pousser **directement sur `main`** (pas de branche ni PR pour Blip).
- À chaque push : mettre à jour `version.txt` ET la constante `APP_VER` dans index.html (même valeur) :
  `OLD=$(cat version.txt) && V=$(date +%s) && sed -i "s/APP_VER=\"$OLD\"/APP_VER=\"$V\"/" index.html && printf "%s" "$V" > version.txt`
- Avant chaque push : vérif syntaxe + `npm test` (tous verts). Ne jamais `npm install playwright` (Playwright déjà installé globalement dans l'environnement cloud).
  Vérif syntaxe : `node -e "const h=require('fs').readFileSync('index.html','utf8');const js=h.split('<script>')[1].split('</script>')[0];try{new Function(js);console.log('syntax ok')}catch(e){console.log('SYNTAX',e.message)}"`
- Ajouter un test dans `tests/run.js` pour chaque fonction importante ; captures avec la variable `SHOTS=<dossier>`.
- Secrets : jamais demander, lire ni committer la clé ElevenLabs, `whsec_`, `sk_` Stripe → uniquement dans les secrets Supabase via le dashboard.
- Supabase : aucune modification destructive. Stripe / argent : on n'y touche pas pour l'instant.
- Marketing : ne JAMAIS dire que l'app est codée avec l'IA ; pas de lien/URL dans les vidéos pour l'instant ; aucune marque GTA/Rockstar.
- Ne jamais mettre mon nom, email ou infos perso dans des requêtes vers des services externes.

## Pièges techniques connus
- Le script inline est enveloppé dans un bloc `{}` : les fonctions ne sont pas globales (tests via l'UI, pas via `window.fn`). Une seule balise `</style>`.
- MapLibre 4.7.1 : `jumpTo` appelle `stop()` et casse les gestes → flag `touching` pendant le guidage.
- OSRM démo renvoie souvent une seule route → alternatives via points de passage (`viaAlts`), filtres anti demi-tour/détour.
- Overpass via `overpass(q, ms)` avec miroirs ; géocodage Photon + IGN `data.geopf.fr` (`index=poi` pour les lieux-dits) + Nominatim en secours.
- Correction vocale : `fixSaid` (« même moi » → « emmène-moi »), `fixBrand` (enseignes écorchées, seuil .75 pour ne pas transformer des villes).
- Dans le conteneur cloud, Overpass et Supabase ne sont pas joignables : tester avec les mocks de `tests/run.js` (`opts.ovp`, `opts.sb`, `opts.said`).

## Façon de bosser
1. Reproduire le problème (Playwright, téléphone 390×780) avant de corriger.
2. Corriger, test ajouté, `npm test`, captures vérifiées à l'œil.
3. Bump version, commit (message en français), push main.
4. Récap en français + ce que je dois tester en voiture.
5. Si je demande encore une fonction alors que personne d'autre ne teste l'app, le dire : la priorité c'est de vrais utilisateurs.
