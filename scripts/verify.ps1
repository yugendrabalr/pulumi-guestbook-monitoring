$ErrorActionPreference = "Stop"

$AppNamespace = if ($env:APP_NAMESPACE) { $env:APP_NAMESPACE } else { "guestbook" }
$MonitoringNamespace = if ($env:MONITORING_NAMESPACE) { $env:MONITORING_NAMESPACE } else { "monitoring" }

Write-Host "1. Guestbook pods"
kubectl get pods -n $AppNamespace

Write-Host "`n2. Monitoring pods"
kubectl get pods -n $MonitoringNamespace

Write-Host "`n3. ServiceMonitor resources"
kubectl get servicemonitor -A

Write-Host "`n4. Guestbook services and metric ports"
kubectl get svc -n $AppNamespace

Write-Host "`n5. Grafana service"
kubectl get svc -n $MonitoringNamespace guestbook-monitoring-grafana

Write-Host "`nVerification commands completed."
Write-Host "Open Prometheus and check Status > Target health for frontend and redis targets."
