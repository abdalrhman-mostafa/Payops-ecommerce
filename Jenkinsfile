pipeline {
    agent any

    options {
        disableConcurrentBuilds()
        timeout(time: 30, unit: 'MINUTES')
        timestamps()
    }

    environment {
        DOCKER_BUILDKIT = '1'
        IMAGE_TAG = "${BUILD_NUMBER}"
        COMPOSE_PROJECT_NAME = "ecommerce-${BUILD_NUMBER}"
        DOCKERHUB_NAMESPACE = 'abdalrhman1'
    }

    stages {
        stage('Build environment setup') {
            steps {
                sh '''
                    set -eu
                    docker version
                    docker compose version
                    node --version
                    npm --version
                    curl --version
                    git --version
                    command -v timeout
                    test -f package.json
                    test -f docker-compose.yml
                    test -f setup-local.mjs
                '''
            }
        }

        stage('Generate local env') {
            steps {
                sh '''
                    set -eu
                    rm -f .env
                    node setup-local.mjs
                '''
            }
        }

        stage('Validate Compose') {
            steps {
                sh 'docker compose config --quiet'
            }
        }

        stage('Install dependencies') {
            steps {
                dir('services/gateway') {
                    sh 'npm ci'
                }
            }
        }

        stage('Unit tests') {
            steps {
                dir('services/gateway') {
                    sh 'npm test'
                }
            }
        }

       
        stage('SonarQube Analysis') {
            steps {
                script {
                    def scannerHome = tool 'SonarQubeScanner'
                    withSonarQubeEnv('SonarQube') {
                        sh "${scannerHome}/bin/sonar-scanner"
                    }
                }
            }
        }

        stage('Quality gate') {
            steps {
                timeout(time: 5, unit: 'MINUTES') {
                    waitForQualityGate abortPipeline: true
                }
            }
        }

        stage('Build all the images') {
            steps {
                sh 'docker compose build'
            }
        }

        stage('Start test stack') {
            steps {
                sh 'docker compose up -d --wait --wait-timeout 240'
            }
        }

        stage('Integration tests') {
            steps {
                sh '''
                    set -eu
                    docker compose exec -T commerce sh -c \
                        'TEST_APP_URL=http://web:3000 TEST_COMMERCE_URL=http://localhost:3000 node /app/scripts/compose-smoke.mjs'
                '''
            }
        }

        stage('Smoke tests') {
            steps {
                sh '''
                    set -eu

                    curl --fail --retry 30 --retry-connrefused \
                        --retry-delay 2 --max-time 5 \
                        http://127.0.0.1:3000/health

                    curl --fail --retry 30 --retry-connrefused \
                        --retry-delay 2 --max-time 5 \
                        http://127.0.0.1:3010/health
                '''
            }
        }

        stage('Push images to Docker Hub') {
            steps {
                withCredentials([usernamePassword(credentialsId: 'dockerhub', usernameVariable: 'DH_USER', passwordVariable: 'DH_TOKEN')]) {
                    sh '''
                        set -eu
                        set +x
                        echo "$DH_TOKEN" | docker login -u "$DH_USER" --password-stdin

                        for svc in identity gateway commerce web; do
                            LOCAL_IMG="${COMPOSE_PROJECT_NAME}-${svc}:latest"
                            IMG="${DOCKERHUB_NAMESPACE}/ecommerce-${svc}:${IMAGE_TAG}"
                            LATEST="${DOCKERHUB_NAMESPACE}/ecommerce-${svc}:latest"
                            docker tag "$LOCAL_IMG" "$IMG"
                            docker tag "$LOCAL_IMG" "$LATEST"

                            echo "Pushing ${IMG} and ${LATEST}..."
                            for attempt in 1 2 3; do
                                if docker push --quiet "$IMG" && docker push --quiet "$LATEST"; then
                                    break
                                fi
                                if [ "$attempt" -eq 3 ]; then
                                    echo "Failed to push ecommerce-${svc} after 3 attempts"
                                    exit 1
                                fi
                                echo "Retrying push for ecommerce-${svc} in 5s (attempt ${attempt}/3)..."
                                sleep 5
                            done
                        done
                    '''
                }
            }
        }
    }

    post {
        failure {
            sh 'docker compose logs --no-color --tail=200 || true'
        }
        cleanup {
            sh '''
                docker compose down --volumes --remove-orphans || true
                rm -f .env || true
                docker logout || true
                docker image prune -f --filter "until=24h" || true
            '''
        }
    }
}