#!/usr/bin/env bash
# Installe (ou met à jour) le monitoring : kube-prometheus-stack + ServiceMonitor + dashboard ShopCRM.
# Relançable sans risque (helm upgrade --install / kubectl apply).
set -euo pipefail
cd "$(dirname "$0")"
CHART_VERSION="94.5.0"

helm repo add prometheus-community https://prometheus-community.github.io/helm-charts >/dev/null 2>&1 || true
helm repo update prometheus-community >/dev/null

echo "==> kube-prometheus-stack $CHART_VERSION (namespace monitoring)"
helm upgrade --install kps prometheus-community/kube-prometheus-stack \
  --version "$CHART_VERSION" --namespace monitoring --create-namespace \
  -f values.yaml --wait --timeout 40m

echo "==> ServiceMonitor des microservices + dashboard Grafana"
kubectl apply -f servicemonitor.yaml
kubectl apply -f dashboard-configmap.yaml

kubectl -n monitoring get pods
IP=$(minikube ip 2>/dev/null || echo "<minikube ip>")
echo
echo "Grafana    : http://$IP:30300   (admin / shopcrm) → dashboard « ShopCRM : vue d'ensemble »"
echo "Prometheus : http://$IP:30900   (Status → Targets : shop-services doit être UP)"
