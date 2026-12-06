# Fonction utilitaire : exécute un script Groovy (lu sur stdin) dans Jenkins via jenkins-cli.
# Usage : jenkins_groovy "utilisateur:motdepasse" < script.groovy
jenkins_groovy() {
  docker exec jenkins sh -c 'test -f /tmp/jenkins-cli.jar || curl -fsSo /tmp/jenkins-cli.jar http://localhost:8080/jnlpJars/jenkins-cli.jar'
  docker exec -i -e JAUTH="$1" jenkins sh -c 'java -jar /tmp/jenkins-cli.jar -s http://localhost:8080/ -http -auth "$JAUTH" groovy ='
}
