# Vinted Deal Hunter

Extension Chrome / Edge / Brave qui repère les annonces Vinted sous-évaluées.

## Installation
1. Sur GitHub : **Code → Download ZIP**, puis décompresser.
2. Ouvrir `chrome://extensions` et activer le **mode développeur**.
3. **Charger l'extension non empaquetée** → choisir le dossier `extension`.
4. Recharger les onglets Vinted.

## Prix de revente
Chaque article évalué affiche **Revends ≈** (prix de vente visé), **rapide** (pour partir vite) et **à afficher** (avec marge de négociation). Ce sont des estimations, pas une garantie de vente.

## Marques suivies
Seules les grandes marques de la liste (Nike, Adidas, Jordan, The North Face, Carhartt…) sont affichées et notées. Zara et les autres sont laissées de côté. Liste modifiable dans **Réglages → Seulement ces marques**.

## Sans ouvrir Vinted
Rien à saisir : une centaine de recherches (marque × vêtement, en version « cote » tous prix et « chasse » à petit prix) sont créées automatiquement. Celles qui trouvent des affaires passent plus souvent. **À chaque ouverture**, l'extension en actualise toute seule dans un onglet en arrière-plan (12 au plus par ouverture, 60 pages par heure, pas plus d'une fois toutes les 3 minutes chacune). C'est un accès automatisé à Vinted : le risque pour le compte décrit plus bas s'applique.

## Utilisation
L'onglet **Articles vus** de l'extension liste en direct les annonces lues. **Ouvrir à côté** l'affiche dans le panneau latéral, qui reste ouvert pendant que tu navigues.

1. Lance une recherche **précise** (marque + type ou modèle) et fais défiler : l'extension apprend les prix.
2. Les badges apparaissent : 🔥 affaire (score et marge), ⚠️ à vérifier, ⛔ écarté, … pas assez de données.
3. **Pour une cote plus fiable**, ouvre le dressing de vendeurs de ta niche : les articles marqués « Vendu » sont enregistrés comme ventes réelles et pèsent plus que les prix demandés.
4. Dans **Réglages → Mes cibles**, saisis les produits dont tu connais le prix de revente (`air max 90 = 55`) : ils sont évalués sans attendre de comparables.
5. Facultatif : dans la fenêtre de l'extension, **+ Surveiller cette page** puis **▶ Surveiller** pour des alertes (bureau, Discord, Telegram). La surveillance ouvre brièvement un onglet en arrière-plan.

## Réglé pour les vêtements
Types distingués (hoodie, pull, polo, maillot, jean, jogging…), matières à ne pas mélanger (cuir, simili, daim, cachemire, soie, Gore-Tex),
défauts propres au textile, marques à ignorer (modifiable) et liste de points à vérifier sur chaque fiche.

## Comparaison des photos (version 4)
**Réglages → Comparer les photos → Enregistrer** : le modèle DINOv2 (environ 25 Mo) est téléchargé une fois depuis Hugging Face, puis tourne sur ton ordinateur. Aucune photo n'est envoyée à un service d'analyse.
Les photos ressemblantes pèsent plus dans la cote, et rattrapent les titres vagues. La fiche montre les annonces les plus proches : clique ✕ si ce n'est pas le même produit.
La comparaison ralentit un peu l'affichage des notes, et ses seuils sont des valeurs de départ à ajuster.

## Les bons réflexes (version 3)
- **Ouvre la fiche** avant d'acheter : un panneau lit la description (défauts, réplique, paiement hors Vinted) et le vendeur.
- **Ventes eBay réelles** : le bouton du panneau ouvre les objets vendus ; la médiane est enregistrée et mélangée à la cote Vinted.
- **J'ai acheté**, puis note le prix de revente dans le **Tableau de bord** : après 5 reventes, les estimations se calibrent sur tes résultats.
- Le tableau de bord mesure la fiabilité de la cote sur les ventes observées, et permet de sauvegarder tes données.

## Comment la cote est calculée
- Comparables : même marque et devise, mêmes références (13 ≠ 14, Pro ≠ standard), même type de produit.
- Prix ramenés à un état commun, valeurs aberrantes retirées, médiane pondérée (similarité, taille, fraîcheur).
- Marge = cote − décote de revente − prix avec protection acheteur − port − frais.
- Mots à risque (réplique, HS, boîte vide…) écartés ; prix trop bas signalés.

## Limites
- Sans dressings visités, la cote repose sur les **prix demandés**, pas sur les ventes réelles. Le prix d'un article vendu est le prix affiché, pas forcément le prix négocié.
- Si les badges manquent : bouton **Diagnostic** dans l'extension, puis envoyer le rapport copié.
- Seuls les titres, prix, marques, états et tailles affichés sont lus. Vérifie toujours photos, description et vendeur.
- Si Vinted change sa page, `extension/lib/parser.js` est le fichier à adapter.

## Règles Vinted et risques
Vinted interdit les bots, le scraping et les outils tiers non autorisés : **ton compte peut être suspendu**.
La surveillance automatique est la fonction la plus exposée ; elle est désactivée par défaut, limitée à une page toutes les 3 minutes minimum et s'arrête si une vérification anti-robot apparaît.
Pas d'achat automatique, pas de contournement de protection.

## Données
Tout reste dans ton navigateur. Si la comparaison photo est activée, le modèle est téléchargé depuis Hugging Face et les vignettes sont relues depuis les serveurs de Vinted. Rien d'autre n'est envoyé, sauf si tu configures Discord ou Telegram (alertes) ou l'analyse IA (titre, prix et photo envoyés à l'API Anthropic, facturée à l'usage). La clé API est stockée en clair dans le profil du navigateur.

## Tests
`npm test`
