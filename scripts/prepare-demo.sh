#!/usr/bin/env bash
# Prépare la démo devant le jury :
#  - crée un client « Jury » avec 2 commandes payées (segment Nouveau, « 1 commande avant Fidèle ») :
#    en direct, sa 3e commande le fait passer Fidèle, et sa 4e reçoit -10 % automatiquement ;
#  - génère du trafic pour que Grafana ait déjà des courbes.
# Usage : ./scripts/prepare-demo.sh [URL]     (défaut : http://localhost:8081, le relais vers l'Ingress)
set -euo pipefail
BASE="${1:-http://localhost:8081}"
cd "$(dirname "$0")/.."
call() { curl -sf -X "$1" "$BASE$2" -H 'Content-Type: application/json' ${4:+-H "Authorization: Bearer $4"} ${3:+-d "$3"}; }

EMAIL="jury$(date +%H%M)@demo.shop"
echo "==> Compte de démo : $EMAIL / demo1234"
T=$(call POST /api/users/register "{\"email\":\"$EMAIL\",\"password\":\"demo1234\",\"name\":\"Jury\"}" | jq -r .token)
PID=$(call GET /api/catalog/products | jq -r '[.[] | select(.stock > 10)][0].id')
for n in 1 2; do
  call POST /api/orders/cart/items "{\"productId\":$PID,\"quantity\":1}" "$T" >/dev/null
  OID=$(call POST /api/orders "" "$T" | jq .id)
  call POST /api/orders/$OID/pay '{"cardNumber":"4242424242424242"}' "$T" >/dev/null
  echo "  ✔ commande #$OID payée"
done
sleep 2
call GET /api/crm/me/recommendation "" "$T" | jq -r '"  CRM : segment \(.segment) – \(.message)"'

echo "==> Trafic pour Grafana"
./scripts/generate-traffic.sh 20 "$BASE"

echo
echo "Prêt ✔  Se connecter sur la boutique avec : $EMAIL / demo1234"
echo "$EMAIL" > /tmp/shopcrm-compte-demo.txt
