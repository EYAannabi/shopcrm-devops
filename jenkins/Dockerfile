# Jenkins LTS + outils du pipeline : docker CLI (via le socket de l'hôte), kubectl, helm, jq
FROM jenkins/jenkins:lts

ARG KUBECTL_VERSION=v1.37.0

USER root
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl gnupg jq \
 # Docker CLI + buildx depuis le dépôt officiel Docker (le démon reste celui de l'hôte)
 && install -m 0755 -d /etc/apt/keyrings \
 && curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc \
 && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
      > /etc/apt/sources.list.d/docker.list \
 && apt-get update \
 && apt-get install -y --no-install-recommends docker-ce-cli docker-buildx-plugin \
 && rm -rf /var/lib/apt/lists/*

# kubectl (même version mineure que le cluster Minikube)
RUN curl -fsSLo /usr/local/bin/kubectl "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/amd64/kubectl" \
 && chmod +x /usr/local/bin/kubectl

# helm 3 (dernière version stable ; servira à l'étape 4 pour kube-prometheus-stack)
RUN HELM_VERSION="$(curl -fsSL https://get.helm.sh/helm3-latest-version)" \
 && curl -fsSL "https://get.helm.sh/helm-${HELM_VERSION}-linux-amd64.tar.gz" | tar -xz -C /tmp \
 && mv /tmp/linux-amd64/helm /usr/local/bin/helm && rm -rf /tmp/linux-amd64

USER jenkins

# Plugins préinstallés : dans l'assistant de démarrage, choisir "Aucun" pour ne rien retélécharger
COPY plugins.txt /usr/share/jenkins/ref/plugins.txt
RUN jenkins-plugin-cli --plugin-file /usr/share/jenkins/ref/plugins.txt
