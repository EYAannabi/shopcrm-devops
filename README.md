# ShopCRM : e-commerce avec CRM intégré

Projet DevOps : une boutique en ligne découpée en **4 microservices Node.js**, conteneurisée avec **Docker**,
déployée sur **Kubernetes (Minikube)**, livrée par un pipeline **Jenkins** et surveillée avec
**Prometheus et Grafana**.

| | |
|---|---|
| **Fonctionnel** | Inscription et connexion, catalogue avec stock, panier, commande, paiement simulé, fiches clients CRM mises à jour automatiquement à chaque commande, tickets SAV |
| **Technique** | Node.js 20 + Express, PostgreSQL 16 (un schéma par service), RabbitMQ (événements asynchrones), JWT, Swagger, Jest |
| **DevOps** | Dockerfiles multi-étapes, docker compose, Kubernetes (Deployments, StatefulSets, Ingress), Kustomize, Jenkins, Docker Hub, Helm, Prometheus, Grafana |

---

## Sommaire

1. [Architecture](#1-architecture)
2. [Les microservices](#2-les-microservices)
3. [Structure du dépôt](#3-structure-du-dépôt)
4. [Prérequis](#4-prérequis)
5. [Lancer en local avec docker compose](#5-lancer-en-local-avec-docker-compose)
6. [Déployer sur Kubernetes (Minikube)](#6-déployer-sur-kubernetes-minikube)
7. [CI/CD avec Jenkins](#7-cicd-avec-jenkins)
8. [Monitoring Prometheus / Grafana](#8-monitoring-prometheus--grafana)
9. [Tests](#9-tests)
10. [Accès depuis la machine hôte](#10-accès-depuis-la-machine-hôte)
11. [Après un redémarrage de la VM](#11-après-un-redémarrage-de-la-vm)
12. [Scénario de démo (10 minutes)](#12-scénario-de-démo-10-minutes)
13. [Choix techniques](#13-choix-techniques)
14. [Dépannage](#14-dépannage)

---

## 1. Architecture

```mermaid
flowchart LR
    U([Navigateur]) -->|http://shop.local| ING

    subgraph K8S["Cluster Kubernetes (Minikube) : namespace shop"]
        ING["Ingress NGINX<br/>API Gateway"]
        FE["frontend<br/>Nginx ×2"]
        US["utilisateurs<br/>:3001 ×2"]
        CA["catalogue<br/>:3002 ×2"]
        CO["commandes<br/>:3003 ×2"]
        CR["crm<br/>:3004 ×2"]
        PG[("PostgreSQL 16<br/>StatefulSet<br/>1 schéma / service")]
        MQ[["RabbitMQ<br/>StatefulSet<br/>exchange shop.events"]]

        ING -->|/| FE
        ING -->|/api/users| US
        ING -->|/api/catalog| CA
        ING -->|/api/orders| CO
        ING -->|/api/crm| CR

        CO -->|"HTTP : réservation du stock"| CA
        CO -->|"publie order.created"| MQ
        MQ -->|"file crm.order-created"| CR

        US --- PG
        CA --- PG
        CO --- PG
        CR --- PG
    end

    subgraph MON["namespace monitoring"]
        PR["Prometheus"] --> GR["Grafana"]
    end
    PR -.->|"scrape /metrics<br/>(ServiceMonitor)"| US & CA & CO & CR

    subgraph CI["CI/CD"]
        GIT[(Dépôt Git)] -->|pollSCM| JK["Jenkins<br/>(conteneur)"]
        JK -->|push| DH[(Docker Hub)]
        JK -->|"kubectl apply -k"| K8S
        DH -.->|pull des images| K8S
    end
```

### Parcours d'une commande

```mermaid
sequenceDiagram
    actor C as Client
    participant CO as commandes
    participant CA as catalogue
    participant DB as PostgreSQL
    participant MQ as RabbitMQ
    participant CR as crm

    C->>CO: POST /api/orders (JWT)
    CO->>CA: POST /api/catalog/reserve (tout ou rien)
    CA-->>CO: prix et noms des produits, stock décrémenté
    CO->>DB: INSERT commande (event_published = false), vidage du panier
    CO-->>C: 201 commande PENDING
    CO->>MQ: order.created (outbox, puis event_published = true)
    MQ->>CR: order.created
    CR->>DB: fiche client créée/mise à jour (idempotent, clé = orderId)
    C->>CO: POST /api/orders/:id/pay
    CO-->>C: PAID (ou 402 si la carte finit par 0000)
```

---

## 2. Les microservices

Chaque service est une application Express indépendante, avec son propre `package.json`, son propre Dockerfile
et **son propre schéma PostgreSQL**. Aucun service ne lit le schéma d'un autre.
Tous exposent les routes suivantes :

| Route | Rôle |
|---|---|
| `/health` | Santé du service et de sa base (readiness et startup probes) |
| `/health/live` | Le processus répond (liveness probe, ne dépend pas de la base) |
| `/metrics` | Métriques Prometheus (`prom-client`) |
| `/api/<préfixe>/docs` | Documentation Swagger interactive |

### utilisateurs (port 3001) : comptes et authentification

| Méthode | Route | Accès | Description |
|---|---|---|---|
| POST | `/api/users/register` | public | Inscription, mot de passe haché avec bcrypt, renvoie un JWT |
| POST | `/api/users/login` | public | Connexion, renvoie un JWT valable 8 h |
| GET | `/api/users/me` | connecté | Profil courant |

Un compte administrateur de démo est créé au démarrage : `admin@shop.local` / `admin123`.

### catalogue (port 3002) : produits et stock

| Méthode | Route | Accès | Description |
|---|---|---|---|
| GET | `/api/catalog/products` | public | Liste des produits |
| GET | `/api/catalog/products/:id` | public | Détail d'un produit |
| POST / PUT / DELETE | `/api/catalog/products[/:id]` | admin | CRUD et mise à jour du stock |
| POST | `/api/catalog/reserve` | connecté | Réservation atomique du stock (transaction, tout ou rien) |

6 produits de démo sont insérés au premier démarrage.

### commandes (port 3003) : panier, commandes, paiement

| Méthode | Route | Description |
|---|---|---|
| GET | `/api/orders/cart` | Voir son panier |
| POST | `/api/orders/cart/items` | Ajouter un produit `{productId, quantity}` |
| DELETE | `/api/orders/cart/items/:productId` | Retirer un produit |
| POST | `/api/orders` | Créer la commande à partir du panier, appliquer la **réduction de fidélité** recommandée par le CRM, puis publier `order.created` |
| GET | `/api/orders` | Mes commandes (admin : `?all=true`) |
| POST | `/api/orders/:id/pay` | Paiement simulé : `4242 4242 4242 4242` est acceptée, une carte finissant par `0000` est refusée |

Toutes les routes exigent un JWT.

### crm (port 3004) : relation client

| Méthode | Route | Accès | Description |
|---|---|---|---|
| GET | `/api/crm/customers` | admin | Fiches clients : nombre de commandes, chiffre d'affaires, segment **VIP** (≥ 500 €), **Fidèle** (≥ 3 commandes) ou **Nouveau** |
| GET | `/api/crm/customers/:userId` | admin | Fiche détaillée : commandes, tickets et réduction recommandée |
| GET | `/api/crm/me/recommendation` | connecté | Recommandation pour le client connecté : segment, réduction (**Fidèle -10 %** code `FIDELE10`, **VIP -15 %** code `VIP15`) et message |
| GET | `/api/crm/tickets` | connecté | Tickets SAV (admin : tous ; client : les siens) |
| POST | `/api/crm/tickets` | connecté | Ouvrir un ticket sur une de **ses** commandes |
| PATCH | `/api/crm/tickets/:id` | admin | Statut : `OPEN`, `IN_PROGRESS`, `RESOLVED` ou `CLOSED` |

Les fiches clients sont alimentées **uniquement** par l'événement `order.created` reçu de RabbitMQ.

#### Recommandation : réduction de fidélité

1. Le CRM calcule le segment du client à partir de ses commandes (reçues par RabbitMQ).
2. À chaque nouvelle commande, le service `commandes` demande au CRM la réduction du client (`GET /api/crm/me/recommendation`, timeout de 2 s).
3. La réduction est appliquée et enregistrée sur la commande (`subtotal`, `discountPercent`, `discountCode`, `total`).
4. **Dégradation gracieuse** : si le CRM ne répond pas, la commande passe quand même, sans réduction (compteur `shop_crm_unavailable_total`).

| Segment | Règle | Réduction |
|---|---|---|
| Nouveau | moins de 3 commandes | aucune (le bandeau indique combien de commandes il reste) |
| Fidèle | 3 commandes ou plus | -10 % (`FIDELE10`) |
| VIP | 500 € dépensés ou plus | -15 % (`VIP15`) |

Test de bout en bout : `./scripts/test-fidelite.sh` (un nouveau client passe 4 commandes ; la 4e reçoit -10 %).

### frontend

Une page HTML/JS sans framework, servie par Nginx en utilisateur non root. Elle permet de s'inscrire, voir les
produits, gérer son panier, commander, payer et ouvrir un ticket. Pour un admin, elle affiche aussi un onglet
**CRM** (clients et tickets) et un formulaire d'ajout de produit.

---

## 3. Structure du dépôt

```
.
├── services/
│   ├── utilisateurs/   catalogue/   commandes/   crm/
│   │   ├── src/            app.js (routes), index.js (démarrage, migrations), openapi.js (Swagger)
│   │   │                   db.js, auth.js, metrics.js, common.js (socle commun)
│   │   ├── tests/          tests Jest + supertest
│   │   ├── Dockerfile      multi-étapes : deps → test → runtime (non root)
│   │   └── package.json / package-lock.json
├── frontend/               index.html, app.js, style.css, nginx.conf, Dockerfile
├── gateway/nginx.conf      API Gateway pour docker compose (rôle de l'Ingress en local)
├── docker-compose.yml      toute la stack en local
├── k8s/                    manifestes Kubernetes + kustomization.yaml
├── Jenkinsfile             pipeline CI/CD
├── jenkins/                image Jenkins (Dockerfile, plugins.txt), scripts de setup, guide
├── monitoring/             valeurs Helm, ServiceMonitor, dashboard Grafana, guide
└── scripts/
    ├── start.sh            à lancer après chaque démarrage de la VM
    ├── k8s-deploy.sh       build + chargement dans Minikube + déploiement
    ├── test-all.sh         tests Jest des 4 services (dans Docker)
    ├── smoke-test.sh       scénario de bout en bout via la gateway
    ├── generate-traffic.sh trafic de démo pour animer Grafana
    ├── test-fidelite.sh    démonstration de la réduction de fidélité (CRM -> commandes)
    └── prepare-demo.sh     avant la démo : compte « Jury » à 2 commandes + trafic Grafana
```

---

## 4. Prérequis

| Outil | Version utilisée | Rôle |
|---|---|---|
| Docker + Compose | 29 / v5 | Conteneurs, Jenkins, driver Minikube |
| Minikube | v1.39 (Kubernetes v1.37) | Cluster local |
| kubectl | v1.36+ | Pilotage du cluster |
| Helm | v3.22 | Installation de kube-prometheus-stack |
| Node.js | 20 *(facultatif)* | Les tests tournent dans des conteneurs `node:20-alpine` |

Ressources conseillées : 4 CPU et 8 Go de RAM pour la VM. Minikube utilise 4 CPU et 4 Go.

---

## 5. Lancer en local avec docker compose

```bash
docker compose up -d --build      # 8 conteneurs : 4 services, front, gateway, PostgreSQL, RabbitMQ
docker compose ps                 # tous "healthy"
./scripts/smoke-test.sh           # scénario complet sur http://localhost:8080
```

| URL | Contenu |
|---|---|
| http://localhost:8080 | Boutique, via la gateway Nginx |
| http://localhost:8080/api/users/docs/ | Swagger (même chose pour `catalog`, `orders`, `crm`) |
| http://localhost:15672 | Console RabbitMQ (`shop` / `shop`) |

Arrêt : `docker compose down`. Ajouter `-v` pour supprimer aussi les données.

---

## 6. Déployer sur Kubernetes (Minikube)

### Les manifestes (`k8s/`)

| Fichier | Contenu |
|---|---|
| `00-namespace.yaml` | Namespace `shop` |
| `01-configmap.yaml` | Configuration non sensible (hôte de la base, URL du catalogue…) |
| `02-secret.yaml` | Mots de passe, clé JWT, URL RabbitMQ *(valeurs de démo)* |
| `10-postgres.yaml` | StatefulSet PostgreSQL, Service headless, volume persistant de 1 Gi |
| `11-rabbitmq.yaml` | StatefulSet RabbitMQ, Service headless, volume persistant de 1 Gi |
| `20` à `23-<service>.yaml` | Deployment (**2 réplicas**, startup, readiness et liveness probes, **limites CPU/RAM**, non root, système de fichiers en lecture seule) et Service |
| `24-frontend.yaml` | Deployment et Service du front |
| `30-ingress.yaml` | **Ingress NGINX = API Gateway** : `shop.local`, routage par préfixe `/api/...` |
| `kustomization.yaml` | Point d'entrée : `kubectl apply -k k8s/` |

### Premier déploiement

```bash
minikube start --driver=docker --cpus=4 --memory=4096 --addons=ingress,metrics-server
./scripts/k8s-deploy.sh                                   # build, minikube image load, apply, attente
echo "$(minikube ip) shop.local" | sudo tee -a /etc/hosts # une seule fois
./scripts/smoke-test.sh http://shop.local
```

Ouvrir **http://shop.local**.

### Commandes utiles

```bash
kubectl -n shop get pods,svc,ingress,pvc
kubectl -n shop logs -f deploy/crm                    # voir les événements order.created arriver
kubectl -n shop delete pod -l app=catalogue           # auto-réparation : les pods sont recréés
kubectl -n shop scale deploy/catalogue --replicas=3   # mise à l'échelle
kubectl -n shop port-forward svc/rabbitmq 15672:15672 # console RabbitMQ du cluster
kubectl top pods -n shop
```

---

## 7. CI/CD avec Jenkins

```mermaid
flowchart LR
    A[Checkout] --> B["Tests<br/>Jest ×4 en parallèle"] --> C["Build<br/>5 images<br/>tag = hash du commit"] --> D[Push Docker Hub] --> E["Déploiement<br/>kubectl apply -k"] --> F["Test de<br/>bout en bout"]
```

- **Déclenchement** : `pollSCM` toutes les 2 minutes. Chaque `git commit` lance donc le pipeline.
- **Tests** : `docker build --target test` exécute `npm ci && npm test` dans l'étape de test de chaque
  Dockerfile. Pas besoin de Node dans Jenkins, et le pipeline s'arrête si un test échoue.
- **Images** : `<utilisateur-dockerhub>/shop-<service>:<hash du commit>`, plus `:latest`.
- **Déploiement** : le pipeline génère un overlay Kustomize qui remplace `local/shop-*:latest` par les images du
  commit, puis exécute `kubectl apply -k` et attend la fin du *rollout*. Les manifestes du dépôt ne sont pas modifiés.
- **Vérification** : `smoke-test.sh` rejoue le parcours complet sur le cluster.

Jenkins tourne dans un conteneur (`jenkins/jenkins:lts`, avec docker CLI, kubectl, helm et jq), utilise le
démon Docker de la VM via son socket et rejoint le réseau `minikube` avec une IP fixe.

```bash
./jenkins/start.sh                      # construit et démarre Jenkins (http://localhost:8090)
./jenkins/setup.sh                      # admin, credential kubeconfig, job "shopcrm"
./jenkins/add-dockerhub-credential.sh   # à lancer soi-même : demande le token Docker Hub sans l'afficher
```

Configuration détaillée, pas à pas dans l'interface, et dépannage : **[jenkins/README.md](jenkins/README.md)**.

---

## 8. Monitoring Prometheus / Grafana

```bash
./monitoring/install.sh     # kube-prometheus-stack (Helm) + ServiceMonitor + dashboard
```

| Outil | URL | Identifiants |
|---|---|---|
| Grafana | http://192.168.49.2:30300/d/shopcrm-overview | `admin` / `shopcrm` |
| Prometheus | http://192.168.49.2:30900 | aucun |

(`192.168.49.2` est l'adresse donnée par `minikube ip`.)

Le dashboard **« ShopCRM : vue d'ensemble »** contient 19 panneaux :
- **activité** : commandes, chiffre d'affaires, paiements refusés, clients mis à jour par le CRM, commandes et paiements par minute ;
- **CRM** : clients par segment (VIP, Fidèle, Nouveau), réductions accordées et leur montant, réductions par code, commandes passées sans réduction car le CRM était indisponible ;
- **pods** : réplicas disponibles, CPU, mémoire, redémarrages ;
- **HTTP** : requêtes par seconde, latence p95, erreurs 4xx/5xx.

Métriques métier exposées : `shop_orders_created_total`, `shop_orders_amount_euros_total`,
`shop_payments_total{result}`, `shop_events_published_total`, `crm_events_processed_total{result}`,
`crm_customers{segment}`, `shop_discounts_total{code}`, `shop_discount_amount_euros_total`, `shop_crm_unavailable_total`.

Pour animer les graphiques : `./scripts/generate-traffic.sh 30`.
Détails : **[monitoring/README.md](monitoring/README.md)**.

---

## 9. Tests

| Service | Tests | Ce qui est vérifié |
|---|---|---|
| utilisateurs | 10 | Validation, hachage bcrypt, JWT, email en double (409), mauvais mot de passe |
| catalogue | 10 | Validation des produits, droits admin (401/403), réservation (stock insuffisant → 409) |
| commandes | 11 | Calcul du total, paiement simulé, panier vide, propagation du 409, compteur Prometheus |
| crm | 11 | Segmentation, idempotence de `order.created`, message invalide rejeté, droits sur les tickets |

```bash
./scripts/test-all.sh                         # 42 tests, dans des conteneurs node:20-alpine
./scripts/smoke-test.sh http://shop.local     # test de bout en bout sur le cluster
```

---

## 10. Accès depuis la machine hôte

`192.168.49.2` (Minikube) n'existe qu'**à l'intérieur de la VM**. Pour ouvrir l'application depuis le
navigateur de la machine physique, un relais Nginx (`access/`, conteneur `shop-relais`) publie les ports sur
l'adresse de la VM (`ip -4 addr show ens33`, par exemple `192.168.140.129`) :

| Depuis la machine hôte | Relayé vers |
|---|---|
| `http://<IP-VM>:8081` | Boutique (Ingress, nom `shop.local` envoyé par le relais) |
| `http://<IP-VM>:3000` | Grafana (NodePort 30300) |
| `http://<IP-VM>:9091` | Prometheus (NodePort 30900) |
| `http://<IP-VM>:8090` | Jenkins (port publié directement par son conteneur) |

```bash
cd access && docker compose up -d     # déjà lancé par ./scripts/start.sh, redémarre seul ensuite
```

Le port 80 de la VM n'est pas utilisé, car il est capté par Traefik, l'Ingress de k3s également installé sur la VM.
Rien n'est à configurer sur la machine hôte.

## 11. Après un redémarrage de la VM

Docker et Jenkins redémarrent seuls. **Minikube non** : c'est un outil de développement, qui démarre à la
demande. Une seule commande suffit :

```bash
./scripts/start.sh
```

Elle démarre Minikube, attend l'application et le monitoring, vérifie Jenkins, lance le test de bout en bout et
affiche toutes les adresses. Les données (PostgreSQL, Prometheus) sont conservées dans des volumes persistants.

---

## 12. Scénario de démo (10 minutes)

> **Guide complet et à jour (15 min, avec fidélité, panne du CRM et plan B) : [DEMO.md](DEMO.md).**
> Préparation : `./scripts/start.sh` puis `./scripts/prepare-demo.sh`.

### Avant de passer (5 minutes avant)

```bash
./scripts/start.sh                  # tout doit être ✔
./scripts/generate-traffic.sh 20    # pour que Grafana ait déjà des courbes
```

Onglets à ouvrir à l'avance :
1. http://shop.local ;
2. Jenkins, http://localhost:8090, job `shopcrm` ;
3. Grafana, http://192.168.49.2:30300/d/shopcrm-overview ;
4. un terminal dans `~/Desktop/devops`.

### Déroulé

| Temps | Montrer | Dire |
|---|---|---|
| **0:00 – 1:30** | Ce README : le schéma d'architecture | « 4 microservices indépendants, une base par schéma, une communication asynchrone par RabbitMQ entre commandes et CRM, un Ingress comme API Gateway. » |
| **1:30 – 3:30** | **La boutique** (http://shop.local) : s'inscrire, ajouter 2 produits au panier, commander, payer avec `4242 4242 4242 4242`, puis ouvrir un ticket SAV | « La commande appelle le catalogue pour réserver le stock, puis publie l'événement `order.created`. » |
| **3:30 – 4:30** | Se reconnecter en **admin** (`admin@shop.local` / `admin123`), onglet **CRM** : le nouveau client est apparu, avec son segment ; passer le ticket à `RESOLVED` | « Le CRM n'a jamais appelé le service commandes : il a réagi à l'événement. Le traitement est idempotent, un message reçu deux fois ne compte qu'une fois. » |
| **4:30 – 6:00** | **Kubernetes** dans le terminal : `kubectl -n shop get pods`, puis `kubectl -n shop delete pod -l app=catalogue` et `kubectl -n shop get pods -w` | « 2 réplicas par service, des probes sur `/health`, des limites CPU/RAM. Je supprime les pods : Kubernetes les recrée tout seul, et la boutique reste accessible. » |
| **6:00 – 8:00** | **Jenkins** : modifier le titre (`sed -i 's#<h1>ShopCRM v2</h1>#<h1>ShopCRM v3</h1>#' frontend/index.html && git commit -am "Titre v3"`), puis montrer le build qui démarre seul et les 6 stages dans *Stage View* | « À chaque commit : tests, build des images taguées avec le hash du commit, push sur Docker Hub, déploiement progressif sans coupure, et test de bout en bout. » Pendant le build, montrer le `Jenkinsfile`. |
| **8:00 – 9:30** | **Grafana** : lancer `./scripts/generate-traffic.sh 30`, puis montrer les commandes par minute, les paiements refusés, CPU et mémoire par pod, les réplicas | « Prometheus collecte `/metrics` sur les 8 pods via un ServiceMonitor. Les compteurs métier comme les commandes ou les refus sont exposés par le code avec prom-client. » |
| **9:30 – 10:00** | Recharger http://shop.local : le titre affiche « v3 ». Puis conclure | « Du commit à la production en environ 2 minutes, testé et surveillé. » |

**Plan B :** si le build est long, montrer un build précédent déjà vert dans Jenkins, et
`kubectl -n shop get deploy -o wide` pour voir les images taguées avec le hash.

### Questions probables du jury

| Question | Réponse |
|---|---|
| Comment fonctionne la réduction de fidélité ? | Le CRM connaît l'historique du client grâce aux événements. Le service commandes lui demande la réduction au moment de commander (appel HTTP synchrone avec un timeout de 2 s). Si le CRM est en panne, la commande passe sans réduction : on préfère perdre une remise que perdre une vente. |
| Pourquoi une seule base ? | Pour garder un périmètre simple, avec **un schéma par service** et aucune lecture croisée. Chaque service pourrait passer sur sa propre base sans changer de code, seulement la configuration. |
| Que se passe-t-il si RabbitMQ tombe ? | Les commandes continuent d'être acceptées. Grâce au **pattern outbox**, l'événement est marqué non publié et renvoyé dès que RabbitMQ revient. Le CRM est idempotent, donc il n'y a pas de doublon. Ce cas a été testé. |
| Et si PostgreSQL redémarre ? | Les services perdent leurs connexions puis se reconnectent, sans planter. La readiness probe retire le pod du trafic le temps nécessaire. La liveness probe (`/health/live`) ne dépend pas de la base, pour éviter des redémarrages en cascade. |
| Les secrets sont dans Git ? | Seulement des **valeurs de démo**. En production : Sealed Secrets, External Secrets ou Vault. Les vrais secrets (token Docker Hub, kubeconfig) sont des credentials Jenkins et ne sont jamais dans le dépôt. |
| Pourquoi Jenkins plutôt que GitHub Actions ? | C'est l'outil du cours. Il tourne sur notre infrastructure et accède directement au cluster local. |
| Comment se fait une mise à jour sans coupure ? | Par une `RollingUpdate` avec `maxUnavailable: 0` : un nouveau pod doit être *ready* avant qu'un ancien soit arrêté. |
| Pourquoi les images ne tournent-elles pas en root ? | Pour limiter l'impact d'une faille : l'utilisateur est `node`, le système de fichiers est en lecture seule et toutes les *capabilities* Linux sont retirées. |

---

## 13. Choix techniques

| Choix | Pourquoi |
|---|---|
| **Un schéma PostgreSQL par service** | Chaque service est propriétaire de ses données (`search_path` limité à son schéma). Le CRM garde sa propre copie des commandes, reçue par événement, au lieu de lire le schéma `commandes`. |
| **RabbitMQ avec exchange topic** | Découplage : commandes ne connaît pas le CRM. D'autres consommateurs (emails, statistiques…) pourraient s'abonner à `order.created` sans modifier commandes. |
| **Pattern outbox** | Évite de perdre un événement si RabbitMQ est indisponible au moment de la commande. `FOR UPDATE SKIP LOCKED` empêche deux réplicas de publier la même commande. |
| **Consommateur idempotent** | `ON CONFLICT (order_id) DO NOTHING` : une redélivrance ne compte pas deux fois. |
| **Réservation de stock atomique** | `UPDATE ... WHERE stock >= quantité` dans une transaction : pas de stock négatif, même avec des commandes simultanées. |
| **JWT avec secret partagé** | Chaque service vérifie le jeton localement, sans appeler le service utilisateurs à chaque requête. |
| **Migrations au démarrage + verrou consultatif** | Pas d'outil externe. `pg_advisory_lock` évite que les 2 réplicas migrent en même temps. |
| **Dockerfile multi-étapes** | L'étape `test` sert à la CI. L'image finale ne contient que les dépendances de production, sur `node:20-alpine`. |
| **Kustomize** | Les manifestes restent lisibles. La CI change seulement les images, via un overlay généré. |
| **Probes séparées** | `startupProbe` laisse 150 s pour démarrer, `readinessProbe` utilise `/health` (avec la base), `livenessProbe` utilise `/health/live` (processus seul). |

---

## 14. Dépannage

| Symptôme | Solution |
|---|---|
| `minikube start` : `Address already in use` | Un conteneur occupe l'IP de Minikube : `docker network inspect minikube`. Jenkins utilise maintenant une IP fixe (`192.168.49.10`) : `cd jenkins && docker compose up -d` |
| `shop.local` ne répond pas | `grep shop.local /etc/hosts` doit donner l'IP de `minikube ip`. Vérifier aussi `kubectl -n ingress-nginx get pods` |
| Un pod en `CrashLoopBackOff` | `kubectl -n shop logs <pod> --previous` |
| Ingress refusé (`failed calling webhook`) | Le contrôleur ingress-nginx n'est pas encore prêt : attendre, puis relancer `kubectl apply -k k8s/` |
| Pipeline en échec | Ouvrir le stage rouge dans Jenkins, puis *Console Output*. Voir le [dépannage Jenkins](jenkins/README.md#dépannage) |
| Grafana « No data » | Générer du trafic : `./scripts/generate-traffic.sh 20` |

---

### Comptes de démo

| Où | Identifiant | Mot de passe |
|---|---|---|
| Boutique (admin) | `admin@shop.local` | `admin123` |
| Grafana | `admin` | `shopcrm` |
| RabbitMQ (docker compose) | `shop` | `shop` |
| Jenkins | `admin` | généré par `jenkins/setup.sh` (dans `~/.jenkins-admin-password`) |

> Ces valeurs ne servent qu'à la démo locale.
