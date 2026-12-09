#!/usr/bin/env bash
# À lancer après chaque démarrage de la VM : relance Minikube, attend que tout soit prêt,
# vérifie Jenkins et affiche les adresses utiles.
# Usage : ./scripts/start.sh
set -uo pipefail
cd "$(dirname "$0")/.."
ok() { echo "  ✔ $*"; }
ko() { echo "  ✘ $*"; }

echo "==> 1/4 Minikube"
if minikube status --format '{{.APIServer}}' 2>/dev/null | grep -q Running; then ok "déjà démarré"
else minikube start >/dev/null 2>&1 && ok "démarré" || { ko "échec de 'minikube start' (relancer à la main pour voir l'erreur)"; exit 1; }; fi

echo "==> 2/4 Application (namespace shop)"
if kubectl -n shop wait --for=condition=Ready pod --all --timeout=300s >/dev/null 2>&1; then ok "$(kubectl -n shop get pods --no-headers | wc -l) pods prêts"
else ko "pods pas tous prêts :"; kubectl -n shop get pods; fi

echo "==> 3/4 Monitoring (namespace monitoring)"
if kubectl -n monitoring wait --for=condition=Ready pod --all --timeout=600s >/dev/null 2>&1; then ok "Prometheus et Grafana prêts"
else ko "monitoring pas encore prêt (Grafana peut mettre quelques minutes) :"; kubectl -n monitoring get pods; fi

echo "==> 4/4 Jenkins"
docker ps --format '{{.Names}}' | grep -qx jenkins || (cd jenkins && DOCKER_GID="$(stat -c %g /var/run/docker.sock)" docker compose up -d >/dev/null 2>&1)
docker network connect minikube jenkins 2>/dev/null || true   # au cas où Jenkins aurait démarré avant Minikube
for _ in $(seq 1 40); do curl -s -o /dev/null localhost:8090/login && break; sleep 3; done
curl -s -o /dev/null localhost:8090/login && ok "Jenkins répond" || ko "Jenkins ne répond pas : docker logs jenkins"

echo "==> Relais pour la machine hôte"
docker ps --format '{{.Names}}' | grep -qx shop-relais || (cd access && docker compose up -d >/dev/null 2>&1)
docker ps --format '{{.Names}}' | grep -qx shop-relais && ok "relais actif (ports 8081, 3000, 9091)" || ko "relais arrêté : cd access && docker compose up -d"

echo "==> Test de bout en bout"
./scripts/smoke-test.sh http://shop.local >/dev/null 2>&1 && ok "scénario complet OK sur http://shop.local" || ko "scénario en échec : ./scripts/smoke-test.sh http://shop.local"

IP=$(minikube ip)
VM=$(ip -4 -o addr show scope global | awk '$2 !~ /^(docker|br-|veth|cni|flannel|ogstun)/ {split($4,a,"/"); print a[1]; exit}')
cat <<TXT

Depuis TA MACHINE (navigateur Windows/Mac) :
  Boutique    : http://$VM:8081
  Jenkins     : http://$VM:8090
  Grafana     : http://$VM:3000/d/shopcrm-overview   (admin / shopcrm)
  Prometheus  : http://$VM:9091

Depuis la VM :
Boutique    : http://shop.local                 (admin : admin@shop.local / admin123)
Jenkins     : http://localhost:8090             (admin / mot de passe dans ~/.jenkins-admin-password)
Grafana     : http://$IP:30300/d/shopcrm-overview   (admin / shopcrm)
Prometheus  : http://$IP:30900
TXT
