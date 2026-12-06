# Monitoring : Prometheus + Grafana

```
 Pods shop (/metrics) ──► ServiceMonitor "shop-services" ──► Prometheus ──► Grafana
 kubelet / cAdvisor   ──► (CPU, mémoire des pods)          ▲               dashboard
 kube-state-metrics   ──► (état des pods, réplicas)  ──────┘   « ShopCRM : vue d'ensemble »
```

| Composant | Rôle |
|---|---|
| **kube-prometheus-stack** (chart Helm 94.5.0) | Installe Prometheus, Grafana, l'opérateur Prometheus, kube-state-metrics et node-exporter |
| `values.yaml` | Réglages pour Minikube : ressources réduites, Alertmanager désactivé, accès en NodePort |
| `servicemonitor.yaml` | Fait scraper `/metrics` sur tous les Services `tier=backend` du namespace `shop`, toutes les 15 s |
| `dashboard-configmap.yaml` | Dashboard importé automatiquement par le sidecar Grafana (label `grafana_dashboard: "1"`) |
| `build-dashboard.py` | Génère le JSON du dashboard et la ConfigMap (à relancer après modification) |

## Installation

Prérequis : Minikube démarré, application déployée (étape 2), Helm 3 installé.

```bash
# Installer Helm 3 si besoin (sans sudo, dans ~/.local/bin)
V=$(curl -fsSL https://get.helm.sh/helm3-latest-version)
curl -fsSL "https://get.helm.sh/helm-$V-linux-amd64.tar.gz" | tar -xz -C /tmp && install -m 755 /tmp/linux-amd64/helm ~/.local/bin/helm

# Installer le monitoring (relançable sans risque)
./monitoring/install.sh
```

Le script exécute :

```bash
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
helm upgrade --install kps prometheus-community/kube-prometheus-stack \
  --version 94.5.0 --namespace monitoring --create-namespace -f monitoring/values.yaml --wait --timeout 40m
kubectl apply -f monitoring/servicemonitor.yaml
kubectl apply -f monitoring/dashboard-configmap.yaml
```

Le premier lancement est long : il faut télécharger environ 700 Mo d'images, dont 490 Mo rien que pour Grafana.

## Accès

| Outil | URL | Identifiants |
|---|---|---|
| Grafana | http://192.168.49.2:30300 (`minikube ip`, port 30300) | `admin` / `shopcrm` |
| Prometheus | http://192.168.49.2:30900 | aucun |

Dashboard : *Dashboards → ShopCRM : vue d'ensemble*. Accès direct : http://192.168.49.2:30300/d/shopcrm-overview

Les dashboards fournis par le chart sont aussi disponibles, par exemple *Kubernetes / Compute Resources / Namespace (Pods)* avec `namespace=shop`.

## Vérifier

```bash
kubectl -n monitoring get pods                         # tous Running
kubectl -n monitoring get servicemonitor shop-services
```

- Prometheus → *Status → Targets* : `serviceMonitor/monitoring/shop-services/0` doit afficher **8/8 up** (4 services × 2 réplicas).
- Prometheus → *Graph*, requête `shop_orders_created_total` : une série par pod `commandes`.
- Animer les graphiques : `./scripts/generate-traffic.sh 30`, puis regarder le dashboard, qui se rafraîchit toutes les 10 s.

## Contenu du dashboard

| Ligne | Panneaux |
|---|---|
| Activité e-commerce | Commandes sur la période, chiffre d'affaires, paiements refusés, clients mis à jour par le CRM, pods Running, commandes/min, paiements/min (acceptés et refusés) |
| Pods (namespace shop) | Réplicas disponibles par déploiement, CPU et mémoire par pod, redémarrages |
| Trafic HTTP | Requêtes/s par service, latence p95, erreurs 4xx/5xx |

Métriques métier exposées par les services :

| Métrique | Service | Signification |
|---|---|---|
| `shop_orders_created_total` | commandes | Commandes créées |
| `shop_orders_amount_euros_total` | commandes | Montant cumulé des commandes |
| `shop_payments_total{result}` | commandes | Paiements `accepted` / `declined` |
| `shop_events_published_total{type}` | commandes | Événements publiés sur RabbitMQ |
| `crm_events_processed_total{result}` | crm | Événements `order.created` traités (`ok`, `duplicate`, `invalid`, `error`) |
| `http_requests_total`, `http_request_duration_seconds` | tous | Trafic et latence HTTP |

> Les compteurs sont propres à chaque pod et repartent de zéro à chaque redéploiement. Les panneaux utilisent
> `increase()` sur la période, qui gère ces remises à zéro mais **extrapole** : la valeur affichée est une
> estimation à ±1 près. Le chiffre exact est dans l'application (onglet CRM).

## Dépannage

| Problème | Solution |
|---|---|
| Grafana redémarre en boucle au 1er démarrage | Il initialise sa base pendant plusieurs minutes. La liveness probe a un délai de 5 min et la limite CPU est de 1,5 (voir `values.yaml`) |
| Cible `shop-services` absente | `kubectl apply -f monitoring/servicemonitor.yaml`. Vérifier que les Services ont le label `tier: backend` |
| Dashboard absent | `kubectl apply -f monitoring/dashboard-configmap.yaml`, puis attendre environ 30 s (sidecar) |
| Panneaux « No data » | Générer du trafic. Les compteurs n'augmentent que lorsqu'il y a des commandes |

Désinstaller : `helm uninstall kps -n monitoring && kubectl delete namespace monitoring`
