pipeline {
    agent any

    options {
        skipDefaultCheckout(true)
        disableConcurrentBuilds()
        timeout(time: 90, unit: 'MINUTES')
        timestamps()
    }
    environment {
        GATEWAY_URL = 'disabled'
        GATEWAY_PUBLIC_URL = 'http://localhost:3010'
        DOCKER_BUILDKIT = '1'
        IMAGE_TAG = "${BUILD_NUMBER}"
        DOCKERHUB_NAMESPACE = 'abdalrhman1'
        COMPOSE_PROJECT_NAME = "ecommerce-${BUILD_NUMBER}"
        AWS_REGION = 'eu-north-1'
        ECR_REGISTRY = '341147942717.dkr.ecr.eu-north-1.amazonaws.com'
        GITOPS_REPO   = 'abdalrhman-mostafa/payops-gitops'
        GITOPS_BRANCH = "main"
        GITOPS_PATH   = "apps/ecommerce/overlays/prod"
    }

    stages {
        stage('Checkout') {
            steps {
                checkout scm
            }
        }

        stage('Initialize build metadata') {
            steps {
                script {
                    def shortCommit = sh(
                        script: 'git rev-parse --short=7 HEAD',
                        returnStdout: true
                    ).trim()

                    env.IMAGE_TAG = "${env.BUILD_NUMBER}-${shortCommit}"
                    env.COMPOSE_PROJECT_NAME = "ecommerce-${env.BUILD_NUMBER}-${shortCommit}"

                    echo "Build number: ${env.BUILD_NUMBER}"
                    echo "Commit: ${shortCommit}"
                    echo "Compose project: ${env.COMPOSE_PROJECT_NAME}"
                    echo "Image tag: ${env.IMAGE_TAG}"
                }
            }
        }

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
                    node -e 'const fs=require("fs"); const p=".env"; const text=fs.readFileSync(p,"utf8"); const key=text.match(/^GATEWAY_TEST_KEY=(.*)$/m)?.[1]; if(!key) throw Error("GATEWAY_TEST_KEY missing"); if(!/^PAYOPS_API_KEY=/m.test(text)) throw Error("PAYOPS_API_KEY missing"); fs.writeFileSync(p,text.replace(/^PAYOPS_API_KEY=.*$/m,`PAYOPS_API_KEY=${key}`),{mode:0o600});'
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
                dir('services/web') {
                    sh 'npm ci'
                }
                dir('services/commerce') {
                    sh 'npm ci'
                }
            }
        }

        stage('Unit tests and coverage') {
            steps {
                dir('services/gateway') {
                    sh '''
                        set -eu
                        npm run test:coverage
                        sed -i 's|^SF:src/|SF:services/gateway/src/|' coverage/lcov.info
                        test -s coverage/lcov.info
                        grep -q '^SF:services/gateway/src/' coverage/lcov.info
                    '''
                }

                dir('services/web') {
                    sh '''
                        set -eu
                        npm run test:coverage
                        sed -i 's|^SF:src/|SF:services/web/src/|' coverage/lcov.info
                        test -s coverage/lcov.info
                        grep -q '^SF:services/web/src/' coverage/lcov.info
                    '''
                }

                dir('services/commerce') {
                    sh '''
                        set -eu
                        npm run test:coverage
                        sed -i 's|^SF:src/|SF:services/commerce/src/|' coverage/lcov.info
                        test -s coverage/lcov.info
                        grep -q '^SF:services/commerce/src/' coverage/lcov.info
                    '''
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
                        'TEST_APP_URL=http://web:3000 \
                        TEST_COMMERCE_URL=http://commerce:3000 \
                        COMMERCE_SERVICE_TOKEN="$COMMERCE_SERVICE_TOKEN" \
                        node /app/scripts/compose-smoke.mjs'
                '''
            }
        }

        stage('Smoke tests') {
            steps {
                sh '''
                    set -eu

                    curl --fail --retry 30 --retry-connrefused \
                        --retry-delay 2 --max-time 5 \
                        http://127.0.0.1:3004/health

                    curl --fail --retry 30 --retry-connrefused \
                        --retry-delay 2 --max-time 5 \
                        http://127.0.0.1:3010/health
                '''
            }
        }

        stage('Push EKS images to ECR') {
            when { branch 'master' }
            steps {
                withAWS(credentials: 'aws-cred-eks-id', region: "${AWS_REGION}") {
                    sh '''
                        set -eu
                        ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text)"
                        if [ "$ACCOUNT_ID" != "341147942717" ]; then
                            echo "AWS credentials resolve to account $ACCOUNT_ID, expected 341147942717."
                            exit 1
                        fi

                        aws ecr get-login-password --region "$AWS_REGION" | \
                            docker login --username AWS --password-stdin "$ECR_REGISTRY"

                        for svc in commerce identity web worker; do
                            SOURCE="${COMPOSE_PROJECT_NAME}-${svc}:latest"
                            TARGET="${ECR_REGISTRY}/ecommerce-${svc}:${IMAGE_TAG}"
                            docker tag "$SOURCE" "$TARGET"
                            docker push "$TARGET"
                        done

                        docker logout "$ECR_REGISTRY"
                    '''
                }
            }
        }

        
        stage('Push backup images to Docker Hub') {
            when { branch 'master' }
            steps {
                withCredentials([
                    usernamePassword(
                        credentialsId: 'dockerhub',
                        usernameVariable: 'DH_USER',
                        passwordVariable: 'DH_TOKEN'
                    )
                ]) {
                    sh '''
                        set -eu
                        set +x

                        DOCKER_CONFIG="$(mktemp -d)"
                        export DOCKER_CONFIG
                        trap 'docker logout >/dev/null 2>&1 || true; rm -rf "$DOCKER_CONFIG"' EXIT

                        printf '%s' "$DH_TOKEN" | \
                            docker login --username "$DH_USER" --password-stdin

                        for svc in commerce identity web worker; do
                            SOURCE="${COMPOSE_PROJECT_NAME}-${svc}:latest"
                            TARGET="${DOCKERHUB_NAMESPACE}/ecommerce-${svc}:${IMAGE_TAG}"

                            echo "Tagging $SOURCE as $TARGET"
                            docker tag "$SOURCE" "$TARGET"

                            echo "Pushing $TARGET"
                            docker push "$TARGET"
                        done
                    '''
                }
            }
        }


        stage('Open GitOps deployment PR') {
            when { branch 'master' }
            steps {
                withCredentials([usernamePassword(
                    credentialsId: 'github-token',
                    usernameVariable: 'GH_USER',
                    passwordVariable: 'GH_TOKEN'
                )]) {
                    sh '''
                        set -eu
                        set +x
                        command -v gh
                        export GH_TOKEN
                        gh auth setup-git --hostname github.com

                        TMP_DIR="$(mktemp -d)"
                        trap 'rm -rf "$TMP_DIR"' EXIT
                        gh repo clone "$GITOPS_REPO" "$TMP_DIR/gitops"

                        cd "$TMP_DIR/gitops"
                        BRANCH="ci/ecommerce-${IMAGE_TAG}"
                        FILE="${GITOPS_PATH}/kustomization.yaml"

                        if git ls-remote --exit-code --heads origin "$BRANCH" >/dev/null 2>&1; then
                            git fetch origin "$BRANCH:refs/remotes/origin/$BRANCH"
                            git checkout -B "$BRANCH" "origin/$BRANCH"
                        else
                            git checkout -b "$BRANCH"
                        fi

                        for svc in commerce identity web worker; do
                            sed -i "/ecommerce-${svc}/,/newTag:/ s/newTag:.*/newTag: \\"${IMAGE_TAG}\\"/" "$FILE"
                            if ! sed -n "/ecommerce-${svc}/,/newTag:/p" "$FILE" | grep -Fq "newTag: \\"${IMAGE_TAG}\\""; then
                                echo "Failed to update ecommerce-${svc} image tag in $FILE."
                                exit 1
                            fi
                        done

                        git diff --check
                        if ! git diff --quiet -- "$FILE"; then
                            git config user.name "jenkins-ci"
                            git config user.email "jenkins-ci@users.noreply.github.com"
                            git add "$FILE"
                            git commit -m "Deploy Ecommerce build ${IMAGE_TAG}"
                            git push --set-upstream origin "$BRANCH"
                        elif ! git ls-remote --exit-code --heads origin "$BRANCH" >/dev/null 2>&1; then
                            echo "GitOps already uses image tag ${IMAGE_TAG}; no PR is needed."
                            exit 0
                        fi

                        if gh pr view "$BRANCH" --repo "$GITOPS_REPO" >/dev/null 2>&1; then
                            echo "GitOps PR already exists for ${IMAGE_TAG}."
                        else
                            gh pr create \
                                --repo "$GITOPS_REPO" \
                                --base "$GITOPS_BRANCH" \
                                --head "$BRANCH" \
                                --title "Deploy Ecommerce build ${IMAGE_TAG}" \
                                --body "Updates Ecommerce production images to build ${IMAGE_TAG}."
                        fi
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
                for svc in web commerce identity worker gateway; do
                    docker rmi "${COMPOSE_PROJECT_NAME}-${svc}:latest" 2>/dev/null || true
                done
                for svc in web commerce identity worker; do
                    docker rmi "${ECR_REGISTRY}/ecommerce-${svc}:${IMAGE_TAG}" 2>/dev/null || true
                done
                docker logout "$ECR_REGISTRY" || true
            '''
        }
    }
}