# Vinted Deal Hunter

Extension Chrome / Edge / Brave qui repère les annonces Vinted sous-évaluées.

## Installation
1. Sur GitHub : **Code → Download ZIP**, puis décompresser.
2. Ouvrir `chrome://extensions` et activer le **mode développeur**.
3. **Charger l'extension non empaquetée** → choisir le dossier `extension`.
4. Recharger les onglets Vinted.

## Utilisation
1. Lance une recherche **précise** (marque + type ou modèle) et fais défiler : l'extension apprend les prix.
2. Les badges apparaissent : 🔥 affaire (score et marge), ⚠️ à vérifier, ⛔ écarté, … pas assez de données.
3. Facultatif : dans la fenêtre de l'extension, **+ Surveiller cette page** puis **▶ Surveiller** pour des alertes (bureau, Discord). La surveillance ouvre brièvement un onglet en arrière-plan.

## Comment la cote est calculée
- Comparables : même marque et devise, mêmes références (13 ≠ 14, Pro ≠ standard), même type de produit.
- Prix ramenés à un état commun, valeurs aberrantes retirées, médiane pondérée (similarité, taille, fraîcheur).
- Marge = cote − décote de revente − prix avec protection acheteur − port − frais.
- Mots à risque (réplique, HS, boîte vide…) écartés ; prix trop bas signalés.

## Limites
- La cote repose sur les **prix demandés**, pas sur les ventes réelles.
- Seuls les titres, prix, marques, états et tailles affichés sont lus. Vérifie toujours photos, description et vendeur.
- Si Vinted change sa page, `extension/lib/parser.js` est le fichier à adapter.

## Règles Vinted et risques
Vinted interdit les bots, le scraping et les outils tiers non autorisés : **ton compte peut être suspendu**.
La surveillance automatique est la fonction la plus exposée ; elle est désactivée par défaut, limitée à une page toutes les 3 minutes minimum et s'arrête si une vérification anti-robot apparaît.
Pas d'achat automatique, pas de contournement de protection.

## Données
Tout reste dans ton navigateur. Rien n'est envoyé, sauf si tu configures Discord (alertes) ou l'analyse IA (titre, prix et photo envoyés à l'API Anthropic, facturée à l'usage). La clé API est stockée en clair dans le profil du navigateur.

## Tests
`npm test`
