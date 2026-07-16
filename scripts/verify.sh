#!/usr/bin/env bash
set -euo pipefail

APP_NAMESPACE="${APP_NAMESPACE:-guestbook}"
MONITORING_NAMESPACE="${MONITORING_NAMESPACE:-monitoring}"

echo "1. Guestbook pods"
kubectl get pods -n "$APP_NAMESPACE"

echo
echo "2. Monitoring pods"
kubectl get pods -n "$MONITORING_NAMESPACE"

echo
echo "3. ServiceMonitor resources"
kubectl get servicemonitor -A

echo
echo "4. Guestbook services and metric ports"
kubectl get svc -n "$APP_NAMESPACE"

echo
echo "5. Grafana service"
kubectl get svc -n "$MONITORING_NAMESPACE" guestbook-monitoring-grafana

echo
echo "Verification commands completed."
echo "Open Prometheus and check Status > Target health for frontend and redis targets."
