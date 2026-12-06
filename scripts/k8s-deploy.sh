#!/usr/bin/env bash
# Construit les images, les charge dans Minikube et déploie l'application.
# Usage : ./scripts/k8s-deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> 1/4 Construction des images (docker compose build)"
docker compose build

echo "==> 2/4 Chargement des images dans Minikube"
# Les images sont copiées depuis le Docker de la machine : pas de re-téléchargement dans le cluster
for img in local/shop-utilisateurs local/shop-catalogue local/shop-commandes local/shop-crm local/shop-frontend; do
  echo "    $img:latest"; minikube image load "$img:latest" --overwrite=true
done
for img in postgres:16-alpine rabbitmq:3.13-management-alpine; do
  minikube image ls | grep -q "${img%%:*}:${img##*:}" || { echo "    $img"; minikube image load "$img"; }
done

echo "==> 3/4 Application des manifestes (kubectl apply -k k8s/)"
kubectl apply -k k8s/
# Les images gardent le tag "latest" : on force le redéploiement pour prendre la nouvelle version
kubectl -n shop rollout restart deployment

echo "==> 4/4 Attente des déploiements"
kubectl -n shop rollout status statefulset/postgres --timeout=180s
kubectl -n shop rollout status statefulset/rabbitmq --timeout=240s
for d in utilisateurs catalogue commandes crm frontend; do
  kubectl -n shop rollout status deployment/$d --timeout=240s
done
kubectl -n shop get pods -o wide
echo
echo "Application déployée. IP Minikube : $(minikube ip)"
echo "Ajouter si besoin : echo \"$(minikube ip) shop.local\" | sudo tee -a /etc/hosts"
echo "Puis ouvrir http://shop.local"
