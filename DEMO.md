# Guide de démo ShopCRM

Démo d'environ **15 minutes**. Chaque étape indique ce qu'il faut **faire**, ce qu'on doit **voir** et ce qu'il faut **dire**.

Adresses depuis la machine hôte (IP de la VM : `192.168.140.129`, affichée à la fin de `./scripts/start.sh`) :

| Outil | Adresse | Identifiants |
|---|---|---|
| Boutique | http://192.168.140.129:8081 | voir les comptes plus bas |
| Jenkins | http://192.168.140.129:8090 | admin / mot de passe dans `~/.jenkins-admin-password` |
| Grafana | http://192.168.140.129:3000/d/shopcrm-overview | admin / shopcrm |
| Prometheus | http://192.168.140.129:9091 | aucun |
| Swagger | http://192.168.140.129:8081/api/orders/docs/ (aussi users, catalog, crm) | aucun |

Depuis la VM elle-même : boutique sur http://shop.local, Jenkins sur http://localhost:8090.

---

## 0. Avant d'éteindre la VM

```bash
cd ~/Desktop/devops
git push            # publier les derniers commits sur GitHub
minikube stop       # arrêt propre du cluster (PostgreSQL et RabbitMQ s'arrêtent proprement)
sudo poweroff
```

Rien d'autre à faire : Jenkins et le relais redémarrent seuls avec Docker. Les données sont dans des volumes
persistants.

---

## 1. Le jour J, 15 minutes avant

### 1.1 Démarrer

```bash
cd ~/Desktop/devops
./scripts/start.sh          # environ 3 à 5 min ; tout doit être ✔ et le test de bout en bout « Scénario OK »
./scripts/prepare-demo.sh   # crée le compte « Jury » (2 commandes) et génère du trafic pour Grafana
```

Note l'email affiché par `prepare-demo.sh` (par exemple `jury1331@demo.shop`, mot de passe `demo1234`).

### 1.2 Ouvrir les onglets dans cet ordre

1. **README sur GitHub**, pour le schéma d'architecture.
2. **Boutique**, http://192.168.140.129:8081 (faire `Ctrl + F5` une fois).
3. **Boutique en navigation privée**, pour être connecté en admin en parallèle.
4. **Jenkins**, job `shopcrm` → *Stage View*.
5. **Grafana**, dashboard « ShopCRM : vue d'ensemble », période *Last 30 minutes*, rafraîchissement *10s*.
6. **Un terminal** sur la VM (ou en SSH : `ssh ubuntu@192.168.140.129`), dans `~/Desktop/devops`.

### 1.3 Vérification express (30 s)

```bash
kubectl -n shop get pods                 # 12 pods Running, 1/1
kubectl -n monitoring get pods           # tout Running
docker ps --format '{{.Names}}'          # jenkins, shop-relais, minikube
```

---

## 2. Déroulé (environ 15 minutes)

### Étape 1 : architecture (1 min 30)

**Montrer :** le schéma du README.

**Dire :** « 4 microservices Node.js indépendants (utilisateurs, catalogue, commandes, CRM), une base PostgreSQL
avec un schéma par service, RabbitMQ pour les événements entre commandes et CRM, et un Ingress NGINX comme
point d'entrée unique. Le tout tourne sur Kubernetes, est déployé par Jenkins et surveillé par Prometheus et Grafana. »

### Étape 2 : la boutique, côté client (3 min)

**Faire :** se connecter avec le compte **Jury** créé par `prepare-demo.sh`.

**Voir :**
- le bandeau « Votre programme fidélité » : segment **Nouveau**, « Encore 1 commande pour devenir client Fidèle » ;
- les 3 paliers à droite (Nouveau, Fidèle -10 %, VIP -15 %), avec « Vous êtes ici » ;
- les vraies photos des produits et les filtres par catégorie.

**Faire :** ajouter 1 ou 2 produits au panier → **Commander** → onglet *Mes commandes* → **Payer** avec
`4242 4242 4242 4242` (montrer la fenêtre de paiement).

**Faire :** revenir sur **Boutique**.

**Voir :** le bandeau devient **bleu, « Fidèle »**, avec le coupon `FIDELE10 -10 %`. Tous les produits affichent un
ruban « -10 % Fidèle » et le prix barré.

**Faire :** ajouter un produit → le panier montre la ligne verte « Réduction Fidèle (-10 %) » → **Commander**.

**Voir :** la notification verte « vous économisez … € ». Dans *Mes commandes* : le prix barré, le badge
`-10 % FIDELE10` et la bannière « Vous avez économisé … € ».

**Dire :** « Le CRM n'a jamais été appelé par la boutique pour compter les commandes : il reçoit l'événement
`order.created` par RabbitMQ et met à jour la fiche client. À la commande suivante, le service commandes lui
demande la réduction à appliquer. »

**En option :** ouvrir un **ticket SAV** sur une commande (bouton *SAV*).

### Étape 3 : le CRM, côté admin (2 min)

**Faire :** dans l'onglet privé, se connecter en **admin** (`admin@shop.local` / `admin123`) → onglet **CRM**.

**Voir :**
- les 5 indicateurs : clients, chiffre d'affaires, réductions accordées, économies clients, tickets ouverts ;
- l'anneau de répartition VIP, Fidèle et Nouveau ;
- le fil « Dernières réductions accordées », où apparaît la commande du compte Jury ;
- les fiches clients : filtrer sur **Fidèle**, où figure le client Jury, avec sa réduction active et la barre « prochain palier » ;
- passer le ticket SAV à **Résolu** avec la liste déroulante.

**Dire :** « Segmentation automatique : Fidèle à partir de 3 commandes, VIP à partir de 500 € d'achats. Le traitement
des événements est idempotent : un message reçu deux fois ne compte qu'une fois. »

### Étape 4 : résilience, le CRM tombe en panne (2 min)

**Faire, dans le terminal :**
```bash
kubectl -n shop scale deploy crm --replicas=0
```

**Faire, dans la boutique (compte Jury) :** commander un produit.

**Voir :** la commande **passe quand même**, sans réduction. Le bandeau fidélité disparaît, car le CRM est
injoignable.

**Faire, dans le terminal :**
```bash
kubectl -n shop exec rabbitmq-0 -- rabbitmqctl -q list_queues name messages
#   crm.order-created   1      <- l'événement attend dans la file
kubectl -n shop scale deploy crm --replicas=2
kubectl -n shop get pods -w        # Ctrl+C quand les 2 pods crm sont Running
kubectl -n shop exec rabbitmq-0 -- rabbitmqctl -q list_queues name messages
#   crm.order-created   0      <- le CRM a rattrapé son retard
```

**Voir :** dans Grafana, le panneau « Commandes sans réduction (CRM indisponible) » passe à 1, en orange.

**Dire :** « Dégradation gracieuse : sans CRM, on perd la remise mais pas la vente. L'événement n'est pas perdu : il
attend dans une file RabbitMQ durable, et le CRM le traite dès son retour. »

### Étape 5 : Kubernetes, l'auto-réparation (1 min 30)

**Faire :**
```bash
kubectl -n shop get pods -o wide
kubectl -n shop delete pod -l app=catalogue --wait=false
kubectl -n shop get pods -w        # les nouveaux pods catalogue apparaissent, puis Ctrl+C
```

Pendant ce temps, recharger la boutique : elle reste accessible.

**Dire :** « 2 réplicas par service, des sondes `/health` (readiness, liveness, startup) et des limites CPU/RAM. Si un
pod meurt, Kubernetes le recrée tout seul, et le Service n'envoie le trafic qu'aux pods prêts. »

### Étape 6 : CI/CD avec Jenkins (3 min)

**Faire :**
```bash
sed -i 's#<h1>ShopCRM v2</h1>#<h1>ShopCRM v3</h1>#' frontend/index.html
git commit -am "Titre v3"
```

**Voir :** en moins de 2 minutes, Jenkins détecte le commit et lance le build. Dans *Stage View* :
Checkout → Tests (en parallèle) → Build des images → Push Docker Hub → Déploiement Minikube → Test de bout en bout.

**Pendant le build (environ 2 à 3 min) :** montrer le `Jenkinsfile` et, dans le terminal :
```bash
kubectl -n shop get deploy -o wide     # les images sont taguées avec le hash du commit
```

**À la fin :** recharger la boutique (`Ctrl + F5`) : le titre affiche **« ShopCRM v3 »**.

**Dire :** « À chaque commit : tests Jest, images taguées avec le hash du commit, push sur Docker Hub, mise à jour
progressive sans coupure (`maxUnavailable: 0`), puis test de bout en bout automatique. Si une étape échoue, rien
n'est déployé. Le push réessaie automatiquement en cas de coupure réseau. »

### Étape 7 : monitoring avec Grafana (2 min)

**Faire :**
```bash
./scripts/generate-traffic.sh 30 http://localhost:8081
```

**Voir, dans le dashboard :**
- **Activité** : commandes par minute, chiffre d'affaires, paiements refusés (environ 20 %, c'est voulu), clients mis à jour par le CRM ;
- **CRM** : anneau des segments, réductions accordées et leur montant, réductions par code (VIP15 pour Alice, Bruno et Chloé) ;
- **Pods** : 2 réplicas par service, CPU et mémoire, redémarrages à 0 ;
- **HTTP** : requêtes par seconde, latence p95 de quelques ms, erreurs 4xx (les paiements refusés) et **aucune 5xx**.

**Dire :** « Prometheus collecte `/metrics` sur chaque pod via un ServiceMonitor. Les métriques métier (commandes,
paiements, segments, réductions) sont exposées par le code avec prom-client. C'est d'ailleurs Grafana qui m'a
montré un vrai problème : RabbitMQ redémarrait en boucle à cause d'une sonde trop agressive, corrigée par une
startupProbe. »

### Conclusion (30 s)

« Du commit à la production en environ 3 minutes, testé, déployé sans coupure et surveillé. L'architecture
événementielle permet au CRM de tomber sans bloquer les ventes. »

---

## 3. Plan B

| Problème | Solution |
|---|---|
| Le build Jenkins est trop long | Montrer un build précédent déjà vert (*Stage View*) et `kubectl -n shop get deploy -o wide` |
| Le build Jenkins est rouge au push (réseau) | Montrer que rien n'a été déployé (sécurité du pipeline), puis cliquer *Lancer un build* |
| La boutique n'affiche pas les nouveautés | `Ctrl + F5` (cache du navigateur) |
| Grafana affiche « No data » | Période *Last 30 minutes*, puis `./scripts/generate-traffic.sh 20 http://localhost:8081` |
| Grafana refuse le mot de passe (compte bloqué) | `kubectl -n monitoring rollout restart deploy/kps-grafana`, attendre 1 min |
| Le compte Jury est déjà Fidèle | Relancer `./scripts/prepare-demo.sh` (crée un nouveau compte) |
| Un pod ne démarre pas | `kubectl -n shop describe pod <nom>` puis `kubectl -n shop logs <nom>` |
| Rien ne répond après le démarrage de la VM | Relancer `./scripts/start.sh` ; vérifier `minikube status` |
| Démo sans réseau | Tout fonctionne hors ligne, sauf le push Docker Hub ; montrer un build vert précédent |

---

## 4. Comptes de démo

| Rôle | Email | Mot de passe | Segment |
|---|---|---|---|
| Admin | admin@shop.local | admin123 | – |
| Client préparé pour la démo | affiché par `prepare-demo.sh` | demo1234 | Nouveau (2 commandes) |
| Clients VIP | alice@demo.shop, bruno@demo.shop, chloe@demo.shop | demo1234 | VIP |
| Carte acceptée | 4242 4242 4242 4242 | | |
| Carte refusée | 4111 1111 1111 0000 | | |

---

## 5. Questions probables du jury (compléments au README, section 12)

| Question | Réponse |
|---|---|
| Comment marche la réduction ? | Le CRM calcule le segment à partir des événements `order.created`. À chaque commande, le service commandes l'interroge (HTTP, timeout de 2 s) et applique la remise, enregistrée sur la commande (sous-total, %, code, total). |
| Pourquoi un appel synchrone pour la réduction, alors que tout le reste est asynchrone ? | Il faut la réponse au moment du calcul du prix. Le timeout et la commande sans remise en cas d'échec évitent que la panne du CRM bloque les ventes. |
| Et Dapr ? | Dapr abstrait la messagerie et les appels entre services via un sidecar. Ici, RabbitMQ est utilisé directement, avec le pattern Outbox, pour maîtriser la fiabilité. Dapr est une évolution possible : il permettrait de changer de broker sans toucher au code. |
| D'où viennent les photos ? | De Wikimedia Commons et Flickr, sous licence Creative Commons. Elles sont intégrées à l'image Docker (aucune dépendance externe), et les crédits sont affichés dans le pied de page. |
| Comment vérifiez-vous que tout marche après un déploiement ? | Le dernier stage Jenkins lance `scripts/smoke-test.sh` : inscription, commande, paiement, fiche CRM par RabbitMQ et ticket SAV. |
| Combien de tests ? | 51 tests Jest (logique métier, API, événements, réductions, panne du CRM), exécutés dans Docker à chaque build. |

---

## 6. Après la démo (facultatif)

Pour remettre le titre en v2 :
```bash
sed -i 's#<h1>ShopCRM v3</h1>#<h1>ShopCRM v2</h1>#' frontend/index.html && git commit -am "Titre v2"
```
