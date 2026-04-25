#!/usr/bin/env bash
set -euo pipefail

if [[ ! -f ".env" ]]; then
  echo ".env not found. Copy .env.example to .env first."
  exit 1
fi

for cmd in docker phala jq sed; do
  if ! command -v "${cmd}" >/dev/null 2>&1; then
    echo "Missing required command: ${cmd}"
    exit 1
  fi
done

set -a
source .env
set +a

if [[ -z "${GH_USER:-}" ]]; then
  echo "GH_USER is required in .env for GHCR push."
  exit 1
fi

for required in ASTER_USER_ADDRESS ASTER_SIGNER_ADDRESS ASTER_SIGNER_PRIVATE_KEY WEBHOOK_SECRET; do
  if [[ -z "${!required:-}" ]]; then
    echo "${required} is required in .env"
    exit 1
  fi
done

IMAGE="ghcr.io/${GH_USER}/quantier-aster-webhook:$(date +%Y%m%d-%H%M%S)"
APP_NAME="${PHALA_APP_NAME:-quantier-aster-wh}"
echo "Building ${IMAGE}"

docker build --platform=linux/amd64 -t "${IMAGE}" .
docker push "${IMAGE}"

sed "s|IMAGE_TAG|${IMAGE}|g" docker-compose.template.yml > docker-compose.yml

APP_ID="$(phala cvms list --json | jq -r --arg APP_NAME "${APP_NAME}" '
  def rows:
    if type=="array" then .
    elif type=="object" then (.items // [])
    else []
    end;
  (rows
    | map(select((.name // .cvmName // "") == $APP_NAME))
    | .[0]
    | (.app_id // .appId // ""))
')"

if [[ -n "${APP_ID}" && "${APP_ID}" != "null" ]]; then
  echo "Updating existing CVM ${APP_NAME} (${APP_ID})..."
  phala deploy \
    --cvm-id "${APP_ID}" \
    --compose docker-compose.yml \
    --image "${PHALA_OS_IMAGE:-dstack-0.5.8}" \
    -e .env \
    --wait
else
  echo "Provisioning CVM ${APP_NAME}..."
  phala deploy \
    --name "${APP_NAME}" \
    --compose docker-compose.yml \
    --instance-type "${PHALA_INSTANCE_TYPE:-tdx.small}" \
    --disk-size "${PHALA_DISK_SIZE:-10G}" \
    --image "${PHALA_OS_IMAGE:-dstack-0.5.8}" \
    -e .env \
    --wait

  APP_ID="$(phala cvms list --json | jq -r --arg APP_NAME "${APP_NAME}" '
    def rows:
      if type=="array" then .
      elif type=="object" then (.items // [])
      else []
      end;
    (rows
      | map(select((.name // .cvmName // "") == $APP_NAME))
      | .[0]
      | (.app_id // .appId // ""))
  ')"
fi

if [[ -z "${APP_ID}" || "${APP_ID}" == "null" ]]; then
  echo "Unable to resolve APP_ID from phala cvms list"
  exit 1
fi

phala envs update "${APP_ID}" \
  -e "ASTER_USER_ADDRESS=${ASTER_USER_ADDRESS}" \
  -e "ASTER_SIGNER_ADDRESS=${ASTER_SIGNER_ADDRESS}" \
  -e "ASTER_SIGNER_PRIVATE_KEY=${ASTER_SIGNER_PRIVATE_KEY}" \
  -e "WEBHOOK_SECRET=${WEBHOOK_SECRET}" \
  -e "ASTER_API_URL=${ASTER_API_URL:-https://fapi.asterdex.com}" \
  -e "ASTER_DEFAULT_LEVERAGE=${ASTER_DEFAULT_LEVERAGE:-20}" \
  -e "MAX_QUANTITY=${MAX_QUANTITY:-0.0002}" \
  -e "MAX_CLOCK_SKEW_MS=${MAX_CLOCK_SKEW_MS:-5000}" \
  -e "CORS_ALLOWED_ORIGINS=${CORS_ALLOWED_ORIGINS:-http://localhost:3005,http://localhost:3000}" \
  -e "USE_REAL_ASTER=true"

echo "Deployed. Public URL template:"
echo "https://${APP_ID}-3002.dstack-pha-prod5.phala.network"

