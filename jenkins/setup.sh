#!/usr/bin/env bash
# Configure Jenkins sans passer par l'interface web :
#   - termine l'assistant de démarrage et définit le mot de passe du compte "admin"
#   - crée le credential "kubeconfig-minikube" (Secret file)
#   - crée le job Pipeline "shopcrm" (dépôt Git local file:///projects/devops)
# Le credential Docker Hub est ajouté à part par add-dockerhub-credential.sh (token saisi au clavier).
# Usage : ./jenkins/setup.sh [mot_de_passe_admin]
set -euo pipefail
cd "$(dirname "$0")"
source ./cli.sh

ADMIN_PASS="${1:-$(head -c 64 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | cut -c1-12)}"
KUBECONFIG_FILE="$HOME/jenkins-kubeconfig.yaml"
[ -f "$KUBECONFIG_FILE" ] || ./export-kubeconfig.sh "$KUBECONFIG_FILE" >/dev/null

# Authentification : mot de passe initial si l'assistant n'a jamais été terminé, sinon celui enregistré
if docker exec jenkins test -f /var/jenkins_home/secrets/initialAdminPassword; then
  CURRENT_PASS="$(docker exec jenkins cat /var/jenkins_home/secrets/initialAdminPassword)"
else
  CURRENT_PASS="$(cat "$HOME/.jenkins-admin-password" 2>/dev/null || true)"
fi

echo "==> Compte admin + fin de l'assistant"
jenkins_groovy "admin:$CURRENT_PASS" <<GROOVY
import jenkins.model.*
import jenkins.install.InstallState
import hudson.security.*
def j = Jenkins.get()
def realm = j.getSecurityRealm()
if (!(realm instanceof HudsonPrivateSecurityRealm)) { realm = new HudsonPrivateSecurityRealm(false); j.setSecurityRealm(realm) }
def user = realm.getUser('admin') ?: realm.createAccount('admin', '$ADMIN_PASS')
user.addProperty(HudsonPrivateSecurityRealm.Details.fromPlainPassword('$ADMIN_PASS'))
user.setFullName('Administrateur')
user.save()
def strategy = new FullControlOnceLoggedInAuthorizationStrategy()
strategy.setAllowAnonymousRead(false)
j.setAuthorizationStrategy(strategy)
j.setInstallState(InstallState.INITIAL_SETUP_COMPLETED)
JenkinsLocationConfiguration.get().setUrl('http://localhost:8090/')
j.save()
println 'admin configuré'
GROOVY
echo "$ADMIN_PASS" > "$HOME/.jenkins-admin-password"; chmod 600 "$HOME/.jenkins-admin-password"
docker exec jenkins rm -f /var/jenkins_home/secrets/initialAdminPassword

echo "==> Credential kubeconfig-minikube"
docker cp "$KUBECONFIG_FILE" jenkins:/tmp/kubeconfig-upload.yaml
jenkins_groovy "admin:$ADMIN_PASS" <<'GROOVY'
import com.cloudbees.plugins.credentials.*
import com.cloudbees.plugins.credentials.domains.Domain
import org.jenkinsci.plugins.plaincredentials.impl.FileCredentialsImpl
def f = new File('/tmp/kubeconfig-upload.yaml')
def cred = new FileCredentialsImpl(CredentialsScope.GLOBAL, 'kubeconfig-minikube', 'kubeconfig Minikube',
    'kubeconfig.yaml', SecretBytes.fromBytes(f.bytes))
def store = SystemCredentialsProvider.getInstance().getStore()
def old = store.getCredentials(Domain.global()).find { it.id == 'kubeconfig-minikube' }
old ? store.updateCredentials(Domain.global(), old, cred) : store.addCredentials(Domain.global(), cred)
f.delete()
println 'credential kubeconfig-minikube enregistré'
GROOVY

echo "==> Job Pipeline shopcrm"
jenkins_groovy "admin:$ADMIN_PASS" <<'GROOVY'
import jenkins.model.Jenkins
def xml = '''<flow-definition plugin="workflow-job">
  <description>Pipeline CI/CD ShopCRM : tests, build, push Docker Hub, déploiement Minikube (voir Jenkinsfile)</description>
  <keepDependencies>false</keepDependencies>
  <properties/>
  <definition class="org.jenkinsci.plugins.workflow.cps.CpsScmFlowDefinition" plugin="workflow-cps">
    <scm class="hudson.plugins.git.GitSCM" plugin="git">
      <configVersion>2</configVersion>
      <userRemoteConfigs><hudson.plugins.git.UserRemoteConfig><url>file:///projects/devops</url></hudson.plugins.git.UserRemoteConfig></userRemoteConfigs>
      <branches><hudson.plugins.git.BranchSpec><name>*/main</name></hudson.plugins.git.BranchSpec></branches>
      <doGenerateSubmoduleConfigurations>false</doGenerateSubmoduleConfigurations>
      <submoduleCfg class="empty-list"/>
      <extensions/>
    </scm>
    <scriptPath>Jenkinsfile</scriptPath>
    <lightweight>true</lightweight>
  </definition>
  <triggers/>
  <disabled>false</disabled>
</flow-definition>'''
def j = Jenkins.get()
def stream = new ByteArrayInputStream(xml.getBytes('UTF-8'))
def job = j.getItem('shopcrm')
if (job) { job.updateByXml(new javax.xml.transform.stream.StreamSource(stream)); println 'job shopcrm mis à jour' }
else { j.createProjectFromXML('shopcrm', stream); println 'job shopcrm créé' }
GROOVY

echo
echo "Jenkins configuré : http://localhost:8090  (utilisateur : admin / mot de passe : $ADMIN_PASS)"
echo "Mot de passe conservé dans ~/.jenkins-admin-password"
echo "Étape suivante : ./jenkins/add-dockerhub-credential.sh"
