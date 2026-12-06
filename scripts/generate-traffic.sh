#!/usr/bin/env bash
# Génère du trafic réaliste pour animer le dashboard Grafana :
# plusieurs clients passent des commandes, environ 1 paiement sur 5 est refusé, quelques tickets SAV.
# Usage : ./scripts/generate-traffic.sh [nombre_de_commandes] [URL]
#   défaut : 30 commandes sur http://shop.local
#   sans /etc/hosts : RESOLVE="shop.local:80:$(minikube ip)" ./scripts/generate-traffic.sh
set -euo pipefail
N="${1:-30}"
BASE="${2:-http://shop.local}"
call() { curl -sf ${RESOLVE:+--resolve "$RESOLVE"} -X "$1" "$BASE$2" -H 'Content-Type: application/json' ${4:+-H "Authorization: Bearer $4"} ${3:+-d "$3"}; }

# 3 clients de démo (créés au premier lancement, réutilisés ensuite)
TOKENS=()
for name in Alice Bruno Chloe; do
  email="$(echo "$name" | tr 'A-Z' 'a-z')@demo.shop"
  t=$(call POST /api/users/login "{\"email\":\"$email\",\"password\":\"demo1234\"}" 2>/dev/null | jq -r .token) || true
  [ -n "${t:-}" ] && [ "$t" != null ] || t=$(call POST /api/users/register "{\"email\":\"$email\",\"password\":\"demo1234\",\"name\":\"$name\"}" | jq -r .token)
  TOKENS+=("$t")
done

# Réapprovisionnement du stock (admin) pour ne jamais tomber en rupture pendant la démo
ADMIN=$(call POST /api/users/login '{"email":"admin@shop.local","password":"admin123"}' | jq -r .token)
for id in $(call GET /api/catalog/products | jq -r '.[] | select(.stock < 20) | .id'); do
  call PUT /api/catalog/products/$id '{"stock":100}' "$ADMIN" >/dev/null
done
PRODUCTS=($(call GET /api/catalog/products | jq -r '.[].id'))

ok=0; ko=0
for i in $(seq 1 "$N"); do
  T=${TOKENS[$((RANDOM % 3))]}
  for _ in $(seq 1 $((RANDOM % 3 + 1))); do
    call POST /api/orders/cart/items "{\"productId\":${PRODUCTS[$((RANDOM % ${#PRODUCTS[@]}))]},\"quantity\":$((RANDOM % 2 + 1))}" "$T" >/dev/null
  done
  OID=$(call POST /api/orders "" "$T" | jq .id)
  if [ $((RANDOM % 5)) -eq 0 ]; then CARD=4111111111110000; else CARD=4242424242424242; fi
  if call POST /api/orders/$OID/pay "{\"cardNumber\":\"$CARD\"}" "$T" >/dev/null 2>&1; then ok=$((ok+1)); else ko=$((ko+1)); fi
  [ $((RANDOM % 6)) -eq 0 ] && call POST /api/crm/tickets "{\"orderId\":$OID,\"subject\":\"Question sur la livraison\"}" "$T" >/dev/null 2>&1 || true
  printf "\r  commandes : %d/%d  (paiements acceptés %d, refusés %d)" "$i" "$N" "$ok" "$ko"
  sleep "0.$((RANDOM % 9 + 1))"
done
echo; echo "Trafic généré ✔ : regarder le dashboard Grafana « ShopCRM : vue d'ensemble »"
