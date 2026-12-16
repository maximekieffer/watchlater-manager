# Watch Later Manager (extension Firefox personnelle)

- **Nettoyage en masse** de « À regarder plus tard » (tout, vues, plus anciennes que N jours, indisponibles).
- **Bouton horloge « Regarder plus tard »** sous les vidéos, juste après « Enregistrer ».
- **Popup** : où vous êtes, lien vers la liste, dernier nettoyage, réglages, diagnostic.

Aucune requête réseau, aucun script distant. L'extension clique dans la page comme vous le feriez,
et ne stocke que les réglages et le résumé du dernier nettoyage (`storage.local`).

## Charger l'extension

1. Firefox → `about:debugging#/runtime/this-firefox`
2. **Charger un module complémentaire temporaire…** → choisir `manifest.json` dans ce dossier.
3. Ouvrir ou recharger un onglet YouTube (vidéo ou `youtube.com/playlist?list=WL`).

Si rien n'apparaît : `about:addons` → Watch Later Manager → **Permissions** → autoriser l'accès à
`www.youtube.com`. Le module temporaire disparaît à la fermeture de Firefox ; il suffit de le recharger.

## Utilisation

**Page « À regarder plus tard »** : le panneau apparaît en haut de la liste.
1. Choisir un mode, puis **Analyser la liste** (défile jusqu'en bas pour tout charger, puis compte).
2. Optionnel : **Exporter la liste (CSV)**.
3. **Supprimer…** : une confirmation (mode et nombre) est toujours demandée.
4. **Arrêter** fonctionne à tout moment ; ce qui est déjà supprimé le reste.

**Page vidéo** : bouton horloge = pas enregistrée ; coche = dans « À regarder plus tard ». Un clic bascule.

## Quand YouTube casse quelque chose : le diagnostic

1. Sur la page qui pose problème (vidéo ou liste), cliquer l'icône de l'extension → **Lancer le diagnostic**.
2. Un fichier `wlm-diagnostic-….json` est téléchargé. Il contient la *structure* de la page
   (balises, classes, attributs aria, noms des champs de données), sans titres, chaînes ni noms de playlists.
3. Le déposer dans `diagnostics/` dans ce dossier et demander la correction à Claude, ou corriger à la main :

**Correction à la main** : tout est dans `selectors.js`.
- `SEL` : chaque entrée est une liste de sélecteurs essayés dans l'ordre. Ajouter la nouvelle variante
  **en tête**, garder les anciennes.
- `DATA` : chemins de lecture des données internes (`.data`) des composants YouTube. C'est la source
  prioritaire ; le HTML sert de secours.
- `TEXT` : libellés et unités de date multilingues.

Après modification : `about:debugging` → **Recharger**, puis recharger l'onglet YouTube.

## Comment ça marche (et sécurité)

- Les infos (id, progression, date, disponibilité) sont lues d'abord dans les données internes de la page
  (`element.wrappedJSObject.data`), sinon dans le HTML.
- Suppression : ⋮ → entrée « Retirer de <playlist> ». L'entrée est identifiée par son action interne
  (`ACTION_REMOVE_VIDEO_BY_VIDEO_ID`, avec vérification de l'id de la vidéo), sinon par le nom de la playlist.
  Si rien n'est trouvé sans ambiguïté, le script s'arrête sans cliquer.
- Après chaque clic, le script vérifie que la vidéo a bien disparu ; sinon il s'arrête.
- Rythme : environ 1,5–2,5 s entre suppressions, avec un peu de hasard (réglable dans le popup).

## Limites connues

- YouTube change souvent sa page : utiliser le diagnostic quand ça casse.
- **Navigation depuis l'accueil ou la recherche** : les permissions ne couvrent que `/watch*` et `/playlist*`.
  Si vous arrivez sur une vidéo en cliquant depuis l'accueil (sans rechargement), le bouton n'apparaît
  qu'après un rechargement (F5). Entre vidéos, ou entre une vidéo et la liste, ça marche.
- **État initial du bouton** : pour savoir si la vidéo est déjà enregistrée, le script ouvre la boîte
  « Enregistrer » de façon invisible environ 2 s après l'arrivée sur la vidéo, puis la referme.
- « Plus anciennes que N jours » utilise la date de mise en ligne si la date d'ajout n'est pas affichée
  (le panneau indique laquelle est utilisée).
- « Vues » = progression ≥ seuil : une vidéo à moitié vue n'est pas supprimée.

## Plan de test

1. Charger sur la page « À regarder plus tard », analyser, vérifier les comptes de chaque mode.
2. Lancer le **Diagnostic** sur la liste et sur une vidéo : tout doit répondre.
3. Tester d'abord « Indisponibles seulement » puis « Vues seulement ».
4. Tester **Arrêter** en cours de route.
5. Ouvrir une vidéo : le bouton apparaît, enregistre, bascule.
6. Passer d'une vidéo à l'autre sans recharger : le bouton revient avec le bon état.
7. Nettoyage complet en dernier (après un export CSV si besoin).
