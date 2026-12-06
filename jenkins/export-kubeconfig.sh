#!/usr/bin/env bash
# Exporte un kubeconfig autonome (certificats intégrés) du cluster Minikube, pour Jenkins.
# Le fichier contient des clés d'accès au cluster : ne pas le versionner.
set -euo pipefail
OUT="${1:-$HOME/jenkins-kubeconfig.yaml}"
kubectl config view --flatten --minify --context minikube > "$OUT"
chmod 600 "$OUT"
echo "kubeconfig écrit dans $OUT (serveur : $(kubectl config view --minify --context minikube -o jsonpath='{.clusters[0].cluster.server}'))"
echo "À importer dans Jenkins comme credential de type 'Secret file' avec l'ID : kubeconfig-minikube"
