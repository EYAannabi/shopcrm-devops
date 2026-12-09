// Pipeline CI/CD ShopCRM
// checkout -> tests (npm test par service) -> build (tag = hash du commit) -> push Docker Hub -> déploiement Minikube
//
// Credentials Jenkins attendus :
//   - dockerhub           : "Username with password" (identifiant Docker Hub + access token)
//   - kubeconfig-minikube : "Secret file" (généré par jenkins/export-kubeconfig.sh)

pipeline {
  agent any

  options {
    timestamps()
    disableConcurrentBuilds()
    buildDiscarder(logRotator(numToKeepStr: '10'))
    timeout(time: 60, unit: 'MINUTES')
  }

  // Vérifie le dépôt toutes les 2 minutes et lance un build à chaque nouveau commit
  triggers {
    pollSCM('H/2 * * * *')
  }

  environment {
    SERVICES        = 'utilisateurs catalogue commandes crm'
    DOCKER_BUILDKIT = '1'
  }

  stages {
    stage('Checkout') {
      steps {
        checkout scm
        script {
          env.TAG = sh(script: 'git rev-parse --short HEAD', returnStdout: true).trim()
          currentBuild.displayName = "#${env.BUILD_NUMBER} (${env.TAG})"
        }
        sh 'git log -1 --pretty="Commit %h : %s (%an)"'
      }
    }

    stage('Tests') {
      // L'étape "test" de chaque Dockerfile exécute "npm ci && npm test" (Jest) :
      // pas besoin de Node.js dans Jenkins, et le build échoue si un test échoue.
      steps {
        script {
          def branches = [:]
          for (s in env.SERVICES.split(' ')) {
            def svc = s
            branches[svc] = {
              sh "docker build --target test -t shop-${svc}-test:${env.TAG} services/${svc}"
            }
          }
          parallel branches
        }
      }
    }

    stage('Build des images') {
      steps {
        withCredentials([usernamePassword(credentialsId: 'dockerhub', usernameVariable: 'DH_USER', passwordVariable: 'DH_PASS')]) {
          sh '''
            for s in $SERVICES; do
              docker build -t "$DH_USER/shop-$s:$TAG" -t "$DH_USER/shop-$s:latest" "services/$s"
            done
            docker build -t "$DH_USER/shop-frontend:$TAG" -t "$DH_USER/shop-frontend:latest" frontend
            docker images "$DH_USER/shop-*" --format "table {{.Repository}}:{{.Tag}}\t{{.Size}}" | grep -E "TAG|$TAG"
          '''
        }
      }
    }

    stage('Push Docker Hub') {
      steps {
        withCredentials([usernamePassword(credentialsId: 'dockerhub', usernameVariable: 'DH_USER', passwordVariable: 'DH_PASS')]) {
          sh '''
            # Le réseau de la VM est instable : jusqu'à 4 tentatives par commande (pause croissante entre deux essais)
            retry() { n=1; until "$@"; do [ $n -ge 4 ] && return 1; echo "Échec, nouvelle tentative ($n/3) dans $((n * 10)) s..."; sleep $((n * 10)); n=$((n + 1)); done; }
            # sh -c : le mot de passe est relu à chaque tentative (stdin ne peut être lu qu'une fois)
            retry sh -c 'echo "$DH_PASS" | docker login -u "$DH_USER" --password-stdin'
            for s in $SERVICES frontend; do
              retry docker push "$DH_USER/shop-$s:$TAG"
              retry docker push "$DH_USER/shop-$s:latest"
            done
          '''
        }
      }
    }

    stage('Déploiement Minikube') {
      steps {
        withCredentials([
          file(credentialsId: 'kubeconfig-minikube', variable: 'KUBECONFIG'),
          usernamePassword(credentialsId: 'dockerhub', usernameVariable: 'DH_USER', passwordVariable: 'DH_PASS')
        ]) {
          sh '''
            # Overlay Kustomize généré : mêmes manifestes que k8s/, images Docker Hub taguées avec le commit
            mkdir -p .deploy
            {
              echo "apiVersion: kustomize.config.k8s.io/v1beta1"
              echo "kind: Kustomization"
              echo "resources: [../k8s]"
              echo "images:"
              for s in $SERVICES frontend; do
                echo "  - name: local/shop-$s"
                echo "    newName: $DH_USER/shop-$s"
                echo "    newTag: \\"$TAG\\""
              done
            } > .deploy/kustomization.yaml
            cat .deploy/kustomization.yaml

            kubectl apply -k .deploy
            for d in $SERVICES frontend; do
              kubectl -n shop rollout status deployment/$d --timeout=600s
            done
            kubectl -n shop get pods -o custom-columns=POD:.metadata.name,STATUS:.status.phase,IMAGE:.spec.containers[0].image
          '''
        }
      }
    }

    stage('Test de bout en bout') {
      steps {
        withCredentials([file(credentialsId: 'kubeconfig-minikube', variable: 'KUBECONFIG')]) {
          sh '''
            NODE_IP=$(kubectl get nodes -o jsonpath='{.items[0].status.addresses[?(@.type=="InternalIP")].address}')
            RESOLVE="shop.local:80:$NODE_IP" ./scripts/smoke-test.sh http://shop.local
          '''
        }
      }
    }
  }

  post {
    always {
      sh 'docker logout || true'
      // Supprime les images de test intermédiaires pour ne pas remplir le disque
      sh 'docker images -q "shop-*-test" | xargs -r docker rmi -f || true'
    }
    success {
      echo "Version ${env.TAG} déployée sur Minikube : http://shop.local"
    }
    failure {
      echo 'Échec du pipeline : consulter le stage en rouge dans la vue Stage View.'
    }
  }
}
