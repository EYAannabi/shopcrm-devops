# CI/CD avec Jenkins

Pipeline défini dans [`../Jenkinsfile`](../Jenkinsfile) :

```
Checkout → Tests (Jest, 4 services en parallèle) → Build des images (tag = hash du commit)
        → Push Docker Hub → Déploiement Minikube (kubectl apply -k) → Test de bout en bout
```

Jenkins tourne dans un conteneur (`jenkins/jenkins:lts` + docker CLI, kubectl, helm, jq) :

- il utilise le **démon Docker de la VM** via le socket `/var/run/docker.sock` ;
- il est branché sur le **réseau Docker `minikube`** pour joindre l'API Kubernetes (`https://192.168.49.2:8443`) ;
- le dépôt Git du projet est monté en lecture seule dans `/projects/devops`.

Prérequis : Minikube démarré (`minikube status`) et l'application déjà déployée une fois (étape 2).

---

## Méthode rapide (automatisée)

```bash
./jenkins/start.sh                       # construit et démarre Jenkins
./jenkins/setup.sh                       # admin + kubeconfig + job shopcrm (affiche le mot de passe admin)
./jenkins/add-dockerhub-credential.sh    # À LANCER SOI-MÊME : demande le token Docker Hub sans l'afficher
```

Puis, dans http://localhost:8090 (utilisateur `admin`, mot de passe affiché par `setup.sh` et conservé dans
`~/.jenkins-admin-password`) : job **shopcrm → Build Now**.

Les sections 1 à 5 ci-dessous décrivent la même configuration faite à la main dans l'interface web
(utile pour comprendre, ou pour l'expliquer pendant la soutenance).

## 1. Lancer Jenkins

```bash
cd ~/Desktop/devops
./jenkins/start.sh
```

Le script construit l'image `shop-jenkins:lts`, démarre le conteneur et affiche le **mot de passe admin initial**.
Pour le récupérer plus tard :

```bash
docker exec jenkins cat /var/jenkins_home/secrets/initialAdminPassword
```

Ouvrir **http://localhost:8090**.

## 2. Assistant de démarrage et plugins

1. Coller le mot de passe admin initial.
2. Écran *Customize Jenkins* : cliquer sur **« Select plugins to install »**, puis sur **« None »** en haut de la liste, puis **Install**.
   Les plugins nécessaires sont **déjà installés dans l'image** (fichier `plugins.txt`). Cela évite de longs téléchargements :
   | Plugin | Rôle |
   |---|---|
   | Pipeline (`workflow-aggregator`) | Jenkinsfile déclaratif, stages, parallel |
   | Git (`git`) | `checkout scm` |
   | Credentials Binding (`credentials-binding`) | `withCredentials` (Docker Hub, kubeconfig) |
   | Pipeline: Stage View (`pipeline-stage-view`) | Vue graphique des stages |
   | Timestamper (`timestamper`) | Horodatage des logs |
   | Workspace Cleanup (`ws-cleanup`) | Nettoyage de l'espace de travail |
3. Créer le compte administrateur, garder l'URL `http://localhost:8090/`, puis **Start using Jenkins**.

Vérification : *Manage Jenkins → Plugins → Installed plugins* doit lister les plugins ci-dessus.

## 3. Credential Docker Hub

1. Sur https://hub.docker.com : *Account settings → Personal access tokens → Generate new token*, avec les droits **Read & Write**. Copier le token.
2. Dans Jenkins : *Manage Jenkins → Credentials → System → Global credentials (unrestricted) → Add Credentials* :
   - **Kind** : `Username with password`
   - **Username** : ton identifiant Docker Hub
   - **Password** : le token Docker Hub
   - **ID** : `dockerhub` (exactement, c'est l'ID utilisé dans le Jenkinsfile)
   - **Description** : Docker Hub

## 4. Credential kubeconfig (accès à Minikube)

1. Générer un kubeconfig autonome, avec les certificats intégrés :
   ```bash
   ./jenkins/export-kubeconfig.sh          # écrit ~/jenkins-kubeconfig.yaml
   ```
2. Dans Jenkins : *Add Credentials* :
   - **Kind** : `Secret file`
   - **File** : sélectionner `~/jenkins-kubeconfig.yaml` (dossier personnel, fichier caché par défaut dans le sélecteur : taper le chemin `/home/ubuntu/jenkins-kubeconfig.yaml`)
   - **ID** : `kubeconfig-minikube`
3. Ce fichier donne un accès administrateur au cluster : ne pas le versionner (il est exclu par `.gitignore`).

> Après un `minikube delete` puis `minikube start`, les certificats changent : refaire cette étape.

## 5. Créer le job Pipeline

1. *Dashboard → New Item* → nom : `shopcrm` → type **Pipeline** → OK.
2. Section **Triggers** : rien à cocher, le `pollSCM` est déclaré dans le Jenkinsfile. Il sera actif après le premier build.
3. Section **Pipeline** :
   - **Definition** : `Pipeline script from SCM`
   - **SCM** : `Git`
   - **Repository URL** : `file:///projects/devops` (le dépôt local monté dans le conteneur)
     *Variante GitHub : l'URL du dépôt, par exemple `https://github.com/<user>/<repo>.git`.*
   - **Branch Specifier** : `*/main`
   - **Script Path** : `Jenkinsfile`
4. **Save**, puis **Build Now**.

Le premier build est long (téléchargement des dépendances npm et push des couches de base sur Docker Hub). Les suivants profitent du cache Docker.

## 6. Vérifier

- Dans Jenkins : les 6 stages doivent être verts dans *Stage View*. La *Console Output* se termine par `Scénario OK ✔`.
- Sur Docker Hub : 5 dépôts `shop-*`, chacun avec les tags `latest` et le hash du commit.
- Sur le cluster, les pods utilisent les images Docker Hub du commit :
  ```bash
  kubectl -n shop get deploy -o custom-columns=NOM:.metadata.name,IMAGE:.spec.template.spec.containers[0].image
  git log -1 --format=%h     # même hash que le tag des images
  ```

## 7. Démo : un commit déclenche le pipeline

```bash
# Exemple : modifier le titre de la boutique
sed -i 's/🛒 ShopCRM/🛒 ShopCRM v2/' frontend/index.html
git commit -am "Front : titre v2"
```

En 2 minutes au plus, Jenkins détecte le commit (pollSCM), lance le build, puis déploie. Ensuite, recharger http://shop.local.

Démo d'un échec : casser un test (par exemple changer `toBe(60.17)` dans `services/commandes/tests/app.test.js`), puis committer. Le stage **Tests** passe au rouge et rien n'est déployé.

## Dépannage

| Problème | Solution |
|---|---|
| `permission denied ... docker.sock` | Relancer via `./jenkins/start.sh` (il passe le bon groupe `DOCKER_GID` au conteneur) |
| `dial tcp 192.168.49.2:8443: connect: no route` | Minikube arrêté : `./scripts/start.sh` |
| `minikube start` : `Address already in use` | Jenkins a pris l'IP de Minikube (ancienne config sans IP fixe) : `cd jenkins && docker compose up -d` puis `minikube start` |
| `x509: certificate signed by unknown authority` (kubectl) | Kubeconfig périmé : refaire l'étape 4 |
| `Cannot use local checkout` / `file:///projects/devops` refusé | L'option `ALLOW_LOCAL_CHECKOUT` est définie dans `jenkins/docker-compose.yml` : relancer `./jenkins/start.sh` |
| Push Docker Hub `denied` / `unauthorized` | Token sans droit Write, ou mauvais identifiant dans le credential `dockerhub` |

Arrêter Jenkins : `cd jenkins && docker compose down`. La configuration et les jobs sont conservés dans le volume `jenkins_home`.
