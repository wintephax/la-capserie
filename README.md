# La capserie

Prototype navigateur (sans installation) du jeu de Caps en réalité augmentée, à deux joueurs.

- **Jouer** : ouvrir le site en https sur deux téléphones (Safari iOS ou Chrome Android), autoriser la caméra.
- **Marqueurs** : `marqueurs.html` (ou `marqueurs-la-capserie.pdf`), une feuille A4 par joueur, imprimée à 100 %. Carré noir = 18 cm.
- **Sans marqueur** : lien « Essayer sans marqueur » sur l'accueil, ou `index.html?demo=1`.

## Techno
- [AR.js](https://github.com/AR-js-org/AR.js) 3.4.5 (suivi du marqueur « Hiro », fonctionne sur iOS et Android sans WebXR) + three.js r149.
- [PeerJS](https://peerjs.com) 1.5.4 : les deux téléphones se relient en WebRTC via un code à 4 lettres. Le serveur de mise en relation public de PeerJS est utilisé par défaut ; `?peerhost=…&peerport=…` permet d'en pointer un autre.
- Tout est statique : n'importe quel hébergeur https convient (GitHub Pages, Netlify…). La caméra exige https.

## Fichiers
- `js/rules.js` : règles maison (revanche x2, x3…, gorgées), logique pure.
- `js/physics.js` : trajectoire de la capsule, rebonds, collisions bouteille/capsule.
- `js/app.js` : AR, rendu 3D, gestes (swipe, jauge), réseau, interface.

## Règles maison
- Faire tomber la capsule de l'autre : +1 point, l'autre remet sa capsule et a une revanche.
- Revanche réussie : x2, puis l'autre a sa revanche en x3, etc.
- Revanche ratée : -1 point et on boit (niveau - 1 gorgées : 1, puis 2, puis 3…).
- Effleurer sans faire tomber ne compte pas. Figure réussie (rebond, effet, carambolage) : +1 bonus. Premier à 10.

## Tester en local
```
python3 -m http.server 8000
```
puis http://localhost:8000 (la caméra marche sur localhost). Pour un téléphone, il faut du https (hébergement ou tunnel).

## Version 2 (novembre 2026)
- Suivi AR : analyse du marqueur à 30 fois par seconde, lissage indépendant du nombre d'images, sauts de pose isolés ignorés, distance du marqueur affichée.
- Stabilisation gyroscope : si le marqueur est perdu un instant, la bouteille reste en place jusqu'à 2,5 s (réglable dans le menu ☰). Sur iPhone, le navigateur demande l'accès aux capteurs de mouvement.
- Performance : la définition du rendu 3D baisse toute seule si le téléphone peine, ressources 3D et sons partagés, pas de rendu derrière les écrans pleins.
- Réseau : détection de coupure, reconnexion automatique de l'invité, lien d'invitation `?join=CODE` (toucher le code en jeu pour le partager).
- Jeu : aperçu de la trajectoire en mode Jauge (entraînement et difficulté Facile), précision affichée en solo, écran maintenu allumé, son et vibrations coupables dans le menu.

## Version 3 (novembre 2026) : chocs et effets
- Le choc est calculé selon l'endroit touché et l'angle d'arrivée (`capImpact` dans `js/physics.js`) : de face la capsule part droit, de biais sur le côté, par en dessous elle saute, poussée par le dessus elle glisse. Frôlée ou tapée à plat sur le dessus, elle vacille et tient bon.
- La capsule lancée ne revient plus toujours vers le lanceur : elle s'arrête net, part sur le côté, continue ou rebondit selon le choc. Les rebonds au sol et sur le verre varient un peu à chaque fois, et le verre renvoie selon sa forme (corps, épaule, goulot).
- La capsule tombée culbute ou vrille, rebondit plusieurs fois, roule parfois sur la tranche, puis tourne sur elle-même en se couchant.
- Effets : étincelles, onde de choc, court ralenti, bouteille qui tremble, sons et vibrations selon la force du choc.
- Difficulté : zone de contact aplatie comme une vraie capsule. En Normal, environ un tiers de lancers gagnants en moins qu'avant (mesuré par simulation). Le tir « Rebond », presque impossible avant, devient jouable mais reste un pari.
- Sans marqueur : case « Jouer sans marqueur » sur l'accueil, valable pour toutes les parties.
