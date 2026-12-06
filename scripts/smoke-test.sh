#!/usr/bin/env bash
# Scénario de bout en bout à travers la gateway :
# inscription -> panier -> commande -> paiement -> fiche CRM créée via RabbitMQ -> ticket SAV
# Usage : ./scripts/smoke-test.sh [URL]   (défaut : http://localhost:8080)
#   Kubernetes : ./scripts/smoke-test.sh http://shop.local
#   Sans /etc/hosts : RESOLVE="shop.local:80:$(minikube ip)" ./scripts/smoke-test.sh http://shop.local
set -euo pipefail
BASE="${1:-http://localhost:8080}"
EMAIL="client$(date +%s)@example.com"
ok() { echo "  ✔ $*"; }
call() { # méthode chemin [json] [token]
  curl -sf ${RESOLVE:+--resolve "$RESOLVE"} -X "$1" "$BASE$2" -H 'Content-Type: application/json' ${4:+-H "Authorization: Bearer $4"} ${3:+-d "$3"}
}

echo "1) Santé des services"
for s in users catalog orders crm; do curl -sf ${RESOLVE:+--resolve "$RESOLVE"} "$BASE/api/$s/docs/" -o /dev/null && ok "Swagger /api/$s/docs accessible"; done

echo "2) Inscription de $EMAIL"
TOKEN=$(call POST /api/users/register "{\"email\":\"$EMAIL\",\"password\":\"secret123\",\"name\":\"Client Test\"}" | jq -r .token)
ok "JWT reçu"

echo "3) Catalogue"
PRODUCT=$(call GET /api/catalog/products | jq '.[0]')
PID=$(jq .id <<<"$PRODUCT"); STOCK=$(jq .stock <<<"$PRODUCT")
ok "produit #$PID $(jq -r .name <<<"$PRODUCT") (stock $STOCK)"

echo "4) Panier + commande"
call POST /api/orders/cart/items "{\"productId\":$PID,\"quantity\":2}" "$TOKEN" >/dev/null
ORDER=$(call POST /api/orders "" "$TOKEN")
OID=$(jq .id <<<"$ORDER"); ok "commande #$OID créée, total $(jq .total <<<"$ORDER") €, statut $(jq -r .status <<<"$ORDER")"
NEW_STOCK=$(call GET /api/catalog/products/$PID | jq .stock)
[ "$NEW_STOCK" -eq $((STOCK - 2)) ] && ok "stock décrémenté : $STOCK -> $NEW_STOCK"

echo "5) Paiement simulé"
STATUS=$(call POST /api/orders/$OID/pay '{"cardNumber":"4242424242424242"}' "$TOKEN" | jq -r .status)
ok "statut : $STATUS"

echo "6) CRM alimenté par l'événement order.created (RabbitMQ)"
ADMIN=$(call POST /api/users/login '{"email":"admin@shop.local","password":"admin123"}' | jq -r .token)
for i in $(seq 1 10); do
  CUSTOMER=$(call GET /api/crm/customers "" "$ADMIN" | jq --arg e "$EMAIL" '.[] | select(.email==$e)')
  [ -n "$CUSTOMER" ] && break; sleep 1
done
[ -n "$CUSTOMER" ] || { echo "  ✘ fiche client non créée"; exit 1; }
ok "fiche client : $(jq -c '{email, ordersCount, totalSpent, segment}' <<<"$CUSTOMER")"

echo "7) Ticket SAV"
TID=$(call POST /api/crm/tickets "{\"orderId\":$OID,\"subject\":\"Colis abîmé\"}" "$TOKEN" | jq .id)
ok "ticket #$TID créé"
call PATCH /api/crm/tickets/$TID '{"status":"RESOLVED"}' "$ADMIN" | jq -r '"  ✔ ticket #\(.id) -> \(.status)"'

if [ "$BASE" = "http://localhost:8080" ]; then
  echo "8) Métrique Prometheus"
  curl -sf http://localhost:3003/metrics | grep '^shop_orders_created_total'
fi
echo "Scénario OK ✔"
