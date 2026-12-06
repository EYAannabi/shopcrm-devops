#!/usr/bin/env bash
# Lance les tests Jest de chaque service dans un conteneur node:20-alpine
# (Node n'a pas besoin d'être installé sur la machine).
set -euo pipefail
cd "$(dirname "$0")/.."
for s in utilisateurs catalogue commandes crm; do
  echo "===== Tests : $s ====="
  docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD/services/$s:/app" -w /app node:20-alpine \
    sh -c "if [ -f package-lock.json ]; then npm ci --no-audit --no-fund --loglevel=error; else npm install --no-audit --no-fund --loglevel=error; fi && npx jest --ci"
done
echo "Tous les tests sont passés ✔"
