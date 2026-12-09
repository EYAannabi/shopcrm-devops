#!/usr/bin/env bash
# Démontre la recommandation de fidélité de bout en bout :
# un nouveau client passe 3 commandes (segment Nouveau, pas de réduction),
# le CRM le passe en « Fidèle » grâce aux événements RabbitMQ, et sa 4e commande reçoit -10 % automatiquement.
# Usage : ./scripts/test-fidelite.sh [URL]      (défaut : http://shop.local)
#   sans /etc/hosts : RESOLVE="shop.local:80:$(minikube ip)" ./scripts/test-fidelite.sh
#   depuis la machine hôte : ./scripts/test-fidelite.sh http://<IP_VM>:8081
set -euo pipefail
BASE="${1:-http://shop.local}"
call() { curl -sf ${RESOLVE:+--resolve "$RESOLVE"} -X "$1" "$BASE$2" -H 'Content-Type: application/json' ${4:+-H "Authorization: Bearer $4"} ${3:+-d "$3"}; }

EMAIL="fidele$(date +%s)@demo.shop"
T=$(call POST /api/users/register "{\"email\":\"$EMAIL\",\"password\":\"demo1234\",\"name\":\"Client Fidèle\"}" | jq -r .token)
PID=$(call GET /api/catalog/products | jq -r '[.[] | select(.stock > 10)][0].id')
echo "Nouveau client : $EMAIL (mot de passe demo1234), produit #$PID"

reco() { call GET /api/crm/me/recommendation "" "$T" | jq -r '"  CRM -> segment \(.segment), \(.ordersCount) commande(s), réduction \(.discountPercent) % : \(.message)"'; }

for n in 1 2 3 4; do
  echo; echo "== Commande n°$n"
  reco
  call POST /api/orders/cart/items "{\"productId\":$PID,\"quantity\":1}" "$T" >/dev/null
  ORDER=$(call POST /api/orders "" "$T")
  echo "$ORDER" | jq -r '"  commande #\(.id) : sous-total \(.subtotal) €, réduction \(.discountPercent) % \(.discountCode // ""), total à payer \(.total) €"'
  call POST /api/orders/$(echo "$ORDER" | jq .id)/pay '{"cardNumber":"4242424242424242"}' "$T" >/dev/null
  # Laisse le temps à l'événement order.created d'arriver au CRM via RabbitMQ
  for _ in $(seq 1 20); do
    [ "$(call GET /api/crm/me/recommendation "" "$T" | jq .ordersCount)" -ge "$n" ] && break
    sleep 0.5
  done
done

echo; echo "== Après 4 commandes"; reco
LAST=$(call GET /api/orders "" "$T" | jq '.[0].discountPercent')
if [ "$LAST" = 10 ]; then echo "Réduction de fidélité appliquée sur la 4e commande ✔"; else echo "ÉCHEC : la 4e commande n'a pas reçu -10 %" >&2; exit 1; fi
