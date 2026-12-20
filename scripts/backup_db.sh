#!/usr/bin/env bash
# Backup MySQL database from Kubernetes Pod (or Docker Compose container)
set -euo pipefail

NAMESPACE="${NAMESPACE:-boardrent}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
OUT_FILE="${BACKUP_DIR}/boardrent_backup_${TIMESTAMP}.sql"

mkdir -p "${BACKUP_DIR}"

POD_NAME="$(kubectl get pod -n "${NAMESPACE}" -l app=boardrent-mysql -o jsonpath='{.items[0].metadata.name}')"
if [[ -z "${POD_NAME}" ]]; then
  echo "ERROR: MySQL pod not found in namespace ${NAMESPACE}" >&2
  exit 1
fi

echo "Backing up MySQL from pod ${POD_NAME} -> ${OUT_FILE} ..."
kubectl exec -n "${NAMESPACE}" "${POD_NAME}" -- sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"' > "${OUT_FILE}"
ls -lh "${OUT_FILE}"
echo "Backup completed successfully."
