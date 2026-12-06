#!/usr/bin/env bash
# Construit et démarre Jenkins, puis affiche le mot de passe administrateur initial.
set -euo pipefail
cd "$(dirname "$0")"
export DOCKER_GID="$(stat -c %g /var/run/docker.sock)"
docker compose up -d --build
echo "Attente du démarrage de Jenkins..."
until docker exec jenkins test -f /var/jenkins_home/secrets/initialAdminPassword 2>/dev/null \
   || docker exec jenkins test -f /var/jenkins_home/config.xml 2>/dev/null; do sleep 3; done
echo
echo "Jenkins : http://localhost:8090"
if docker exec jenkins test -f /var/jenkins_home/secrets/initialAdminPassword; then
  echo "Mot de passe admin initial : $(docker exec jenkins cat /var/jenkins_home/secrets/initialAdminPassword)"
fi
