#!/usr/bin/env bash
# Enregistre le credential "dockerhub" dans Jenkins.
# Le token est saisi au clavier (non affiché) et envoyé directement à Jenkins via stdin :
# il n'apparaît ni à l'écran, ni dans l'historique, ni dans un fichier.
set -euo pipefail
cd "$(dirname "$0")"
source ./cli.sh
ADMIN_PASS="$(cat "$HOME/.jenkins-admin-password")"

read -rp "Identifiant Docker Hub : " DH_USER
read -rsp "Access token Docker Hub (rien ne s'affiche) : " DH_TOKEN; echo
[ -n "$DH_USER" ] && [ -n "$DH_TOKEN" ] || { echo "Identifiant et token obligatoires"; exit 1; }

echo "Vérification du token auprès de Docker Hub..."
CODE=$(curl -s -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' \
  --data-binary @- https://hub.docker.com/v2/users/login <<JSON
{"username":"$DH_USER","password":"$DH_TOKEN"}
JSON
)
[ "$CODE" = "200" ] && echo "  ✔ token valide" || echo "  ⚠ Docker Hub répond HTTP $CODE : vérifier le token si le stage Push échoue"

# Le token est transmis dans le corps du script Groovy (stdin), jamais en argument de commande
jenkins_groovy "admin:$ADMIN_PASS" <<GROOVY
import com.cloudbees.plugins.credentials.*
import com.cloudbees.plugins.credentials.domains.Domain
import com.cloudbees.plugins.credentials.impl.UsernamePasswordCredentialsImpl
def cred = new UsernamePasswordCredentialsImpl(CredentialsScope.GLOBAL, 'dockerhub', 'Docker Hub', '''$DH_USER''', '''$DH_TOKEN''')
def store = SystemCredentialsProvider.getInstance().getStore()
def old = store.getCredentials(Domain.global()).find { it.id == 'dockerhub' }
old ? store.updateCredentials(Domain.global(), old, cred) : store.addCredentials(Domain.global(), cred)
println '  ✔ credential dockerhub enregistré dans Jenkins'
GROOVY
unset DH_TOKEN
