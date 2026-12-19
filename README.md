# Blip

GPS néon en application web (PWA) : navigation et itinéraires alternatifs, signalements, Amis / Messages / Convoi, assistante vocale Lucia, récompenses au kilomètre, carte de fin de sortie à partager.
L'app tient dans `index.html` (avec `sw.js`, `manifest.json`, `legal.html` et `vendor/`). Le serveur est un projet Supabase (comptes, convois, amis, messages).

## Mettre en ligne
1. `npm test` : tous les tests doivent être au vert.
2. Mettre à jour `version.txt` **et** la constante `APP_VER` dans `index.html` (même valeur) : les téléphones se rechargent tout seuls.
3. Pousser sur `main` (GitHub Pages).

## Tests
```
npm install
npx playwright install chromium
npm test
```
Les tests (Playwright, téléphone 390×780) simulent le GPS, l'itinéraire, la recherche et le serveur (faux Supabase dans `tests/fake-supabase.mjs`). Ils couvrent : ouverture et accueil, recherche → GO → guidage, recalcul hors route, pannes (itinéraire, GPS), voix et raccourci Siri, convoi (à deux téléphones, lien d'invitation, public, fin de sortie), amis, récompenses, Premium, page légale et panneau admin.

Variables utiles :
- `ONLY="texte"` : ne lance que les tests dont le nom contient ce texte (ex. `ONLY="Convoi public" npm test`).
- `SHOTS=dossier` : enregistre des captures d'écran dans ce dossier.
- `PORT=8813` : port du petit serveur local (8799 par défaut).

Le test « Voix : lieux » est lent et échoue parfois au hasard : le relancer seul avant de s'inquiéter.

## Panneau admin
`admin.html` (+ `admin.js`) : tableau de bord pour gérer Blip (chiffres clés, membres, Premium offert, blocage de comptes, convois, signalements, journal des actions).
- Accès réservé aux comptes listés dans la table `private.admins` de Supabase.
- Connexion par e-mail et mot de passe, puis code à 6 chiffres (application d'authentification) obligatoire à chaque session.
- La sécurité est appliquée côté serveur : chaque fonction `admin_*` vérifie que le compte est admin et connecté avec le code. La page n'est qu'un écran, sans le serveur elle ne reçoit rien.
- Côté page : interdiction d'être affichée dans une iframe, politique de sécurité du contenu (CSP) stricte, et les données venant du serveur ne sont jamais écrites avec `innerHTML`.

## Dépendances embarquées
`vendor/maplibre-4.7.1/` : MapLibre GL JS 4.7.1 (licence BSD, voir `LICENSE.txt`).
