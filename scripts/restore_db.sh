#!/usr/bin/env bash
# Restore MySQL database from a .sql dump file into the Kubernetes MySQL Pod
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <path-to-backup.sql>" >&2
  exit 1
fi

BACKUP_FILE="$1"
NAMESPACE="${NAMESPACE:-boardrent}"

if [[ ! -f "${BACKUP_FILE}" ]]; then
  echo "ERROR: Backup file not found: ${BACKUP_FILE}" >&2
  exit 1
fi

POD_NAME="$(kubectl get pod -n "${NAMESPACE}" -l app=boardrent-mysql -o jsonpath='{.items[0].metadata.name}')"
echo "Restoring ${BACKUP_FILE} into pod ${POD_NAME}..."
kubectl exec -i -n "${NAMESPACE}" "${POD_NAME}" -- sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"' < "${BACKUP_FILE}"
echo "Restore completed. Verify row counts:"
kubectl exec -n "${NAMESPACE}" "${POD_NAME}" -- sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE" -e "SELECT COUNT(*) AS games FROM board_games; SELECT COUNT(*) AS rentals FROM rentals;"'
