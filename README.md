# Guestbook Application with Prometheus and Grafana

This project extends the Pulumi Kubernetes Guestbook example. It deploys the Guestbook application and adds monitoring with Prometheus and Grafana.

## What this project deploys

* One Redis leader pod.
* Two Redis replica pods.
* Three Guestbook frontend pods.
* Redis Exporter sidecars for backend metrics.
* Blackbox Exporter sidecars for frontend HTTP checks.
* Prometheus Operator and Prometheus.
* Grafana with a NodePort or LoadBalancer service.
* Two `ServiceMonitor` resources.
* A basic Grafana dashboard.

## Monitoring design

The original Guestbook frontend does not provide a Prometheus `/metrics` endpoint. This project adds a Blackbox Exporter sidecar to every frontend pod. Prometheus calls the exporter, and the exporter checks the Guestbook page on `localhost:80`.

The Redis leader and replica pods have Redis Exporter sidecars. These exporters provide Redis metrics on port `9121`.

Prometheus also collects Kubernetes container metrics. Grafana can show frontend CPU and memory usage from these metrics.

```mermaid
flowchart LR
    U\\\[User] --> F\\\[Frontend Service]
    F --> FP\\\[Frontend Pods]
    FP --> R1\\\[Redis Leader]
    FP --> R2\\\[Redis Replicas]

    P\\\[Prometheus] --> FSM\\\[Frontend ServiceMonitor]
    FSM --> BB\\\[Blackbox Exporter Sidecars]
    BB --> FP

    P --> RSM\\\[Redis ServiceMonitor]
    RSM --> RE\\\[Redis Exporter Sidecars]
    RE --> R1
    RE --> R2

    P --> G\\\[Grafana]
```

## Project files

```text
guestbook-monitoring-pulumi/
├── dashboard/
│   └── guestbook-dashboard.json
├── scripts/
│   ├── verify.ps1
│   └── verify.sh
├── .gitignore
├── index.ts
├── package.json
├── package-lock.json
├── Pulumi.dev.yaml.example
├── Pulumi.yaml
├── README.md
└── tsconfig.json
```

## Prerequisites

Install these tools before starting:

* Node.js 20 or later.
* Pulumi CLI.
* `kubectl`.
* A Kubernetes cluster.
* Minikube, Docker Desktop Kubernetes, EKS, AKS, GKE, or another Kubernetes cluster.

The included `kube-prometheus-stack` chart requires Kubernetes 1.25 or later.

For Minikube, use at least 4 CPUs and 8 GB memory because Prometheus and Grafana need more resources than the Guestbook application alone.

```bash
minikube start --cpus=4 --memory=8192
```

Check that `kubectl` is connected to the correct cluster:

```bash
kubectl config current-context
kubectl get nodes
```

## Step 1: Open the project folder

```bash
cd guestbook-monitoring-pulumi
```

## Step 2: Install Node.js packages

```bash
npm install
```

Check the TypeScript code:

```bash
npm run build
```

## Step 3: Log in to Pulumi

Use the Pulumi cloud backend:

```bash
pulumi login
```

A local backend can also be used:

```bash
pulumi login --local
```

## Step 4: Create a Pulumi stack

```bash
pulumi stack init dev
```

## Step 5: Configure the deployment

### Minikube configuration

```bash
pulumi config set isMinikube true
pulumi config set nodeAddress "$(minikube ip)"
pulumi config set --secret grafanaAdminPassword guestbook-admin
```

PowerShell commands:

```powershell
pulumi config set isMinikube true
$MinikubeIp = minikube ip
pulumi config set nodeAddress $MinikubeIp
pulumi config set --secret grafanaAdminPassword guestbook-admin
```

### Cloud Kubernetes configuration

Use this for EKS, AKS, GKE, or another cluster that supports LoadBalancer services:

```bash
pulumi config set isMinikube false
pulumi config set --secret grafanaAdminPassword guestbook-admin
```

`guestbook-admin` is only a simple assignment password. Use a stronger password for a real environment.

## Step 6: Preview the resources

```bash
pulumi preview
```

Review the resource list before deploying.

## Step 7: Deploy the project

```bash
pulumi up
```

Select `yes` when Pulumi asks for confirmation.

The deployment creates the application in the `guestbook` namespace and monitoring tools in the `monitoring` namespace.

## Step 8: View Pulumi outputs

```bash
pulumi stack output
```

Important outputs include:

* `frontendUrl`
* `grafanaUrl`
* `grafanaAdminUser`
* `grafanaAdminPassword`
* `prometheusPortForwardCommand`
* `grafanaPortForwardCommand`

The Grafana password is stored as a Pulumi secret. Show it with:

```bash
pulumi stack output grafanaAdminPassword --show-secrets
```

Default Grafana login used by this project:

```text
Username: admin
Password: guestbook-admin
```

The password can be different when another value is set with Pulumi config.

## Step 9: Open the Guestbook application

Get the URL:

```bash
pulumi stack output frontendUrl
```

For Minikube, a NodePort service is created on port `30080`.

Some Minikube drivers do not allow direct access through the Minikube IP. Use this command when the output URL does not open:

```bash
minikube service -n guestbook frontend --url
```

A port-forward can also be used:

```bash
kubectl port-forward -n guestbook svc/frontend 8080:80
```

Then open:

```text
http://localhost:8080
```

Add a few Guestbook messages. This produces Redis activity that can be viewed in Grafana.

## Step 10: Open Grafana

Get the Grafana URL:

```bash
pulumi stack output grafanaUrl
```

For Minikube, Grafana uses NodePort `30030`.

When the NodePort URL does not open, use:

```bash
minikube service -n monitoring guestbook-monitoring-grafana --url
```

A port-forward works on every cluster:

```bash
kubectl port-forward -n monitoring svc/guestbook-monitoring-grafana 3000:80
```

Then open:

```text
http://localhost:3000
```

Log in with the admin username and password from the Pulumi outputs.

## Step 11: Open the Guestbook dashboard

In Grafana:

1. Select **Dashboards**.
2. Select **Browse**.
3. Open **Guestbook Application Monitoring**.

The dashboard is created automatically from the ConfigMap in `dashboard/guestbook-dashboard.json`.

The dashboard includes:

* Frontend availability.
* Frontend response time.
* Frontend CPU usage.
* Frontend memory usage.
* Redis commands per second.
* Redis connected clients.
* Ready Guestbook pods.

## Step 12: Verify Prometheus scraping

Start a Prometheus port-forward:

```bash
kubectl port-forward -n monitoring svc/guestbook-monitoring-prometheus 9090:9090
```

Open:

```text
http://localhost:9090/targets
```

Look for Guestbook targets. The frontend target should use the `frontend-metrics` service. Redis targets should use the `redis-leader` and `redis-replica` services.

The target state should be `UP`.

Run these Prometheus queries:

```promql
probe\\\_success{namespace="guestbook"}
```

A value of `1` means the frontend HTTP check passed.

```promql
probe\\\_duration\\\_seconds{namespace="guestbook"}
```

This shows the frontend HTTP check duration.

```promql
redis\\\_up{namespace="guestbook"}
```

A value of `1` means the Redis exporter connected to Redis.

```promql
redis\\\_connected\\\_clients{namespace="guestbook"}
```

This shows connected Redis clients.

```promql
container\\\_memory\\\_working\\\_set\\\_bytes{namespace="guestbook",container="frontend"}
```

This shows frontend container memory usage.

## Command-line verification

Linux or macOS:

```bash
./scripts/verify.sh
```

Windows PowerShell:

```powershell
./scripts/verify.ps1
```

The scripts check pods, services, ServiceMonitor resources, and the Grafana service.

## Check the ServiceMonitor resources

```bash
kubectl get servicemonitor -n guestbook
```

Expected resources:

```text
guestbook-frontend
guestbook-redis
```

View their full configuration:

```bash
kubectl describe servicemonitor guestbook-frontend -n guestbook
kubectl describe servicemonitor guestbook-redis -n guestbook
```

## Check metric endpoints directly

List frontend pods:

```bash
kubectl get pods -n guestbook -l app=frontend
```

Forward one Blackbox Exporter sidecar through the internal metrics service:

```bash
kubectl port-forward -n guestbook svc/frontend-metrics 9115:9115
```

Open this URL:

```text
http://localhost:9115/probe?module=http\\\_2xx\\\&target=http://127.0.0.1:80/
```

Look for:

```text
probe\\\_success 1
```

Forward the Redis leader exporter:

```bash
kubectl port-forward -n guestbook svc/redis-leader 9121:9121
```

Open:

```text
http://localhost:9121/metrics
```

Look for Redis metrics such as `redis\\\_up` and `redis\\\_connected\\\_clients`.

## Troubleshooting

### Pods are pending

Prometheus and Grafana need more memory and CPU. Increase Minikube resources:

```bash
minikube stop
minikube delete
minikube start --cpus=4 --memory=8192
```

### Grafana URL says the LoadBalancer address is pending

Check the service:

```bash
kubectl get svc -n monitoring guestbook-monitoring-grafana
```

Use the port-forward command while waiting for the cloud LoadBalancer:

```bash
kubectl port-forward -n monitoring svc/guestbook-monitoring-grafana 3000:80
```

### Guestbook targets are missing in Prometheus

Check the ServiceMonitor resources:

```bash
kubectl get servicemonitor -A
```

Check the Prometheus custom resource selector:

```bash
kubectl get prometheus -n monitoring -o yaml
```

Check the services and named metric ports:

```bash
kubectl get svc -n guestbook -o yaml
```

### A Redis target is down

Check the Redis pod logs:

```bash
kubectl logs -n guestbook deployment/redis-leader -c redis-leader
kubectl logs -n guestbook deployment/redis-leader -c redis-exporter
kubectl logs -n guestbook deployment/redis-replica -c redis-exporter
```

### The Grafana dashboard has no data

Confirm that Prometheus targets are `UP`. Also wait for at least two scrape cycles. The scrape interval is 15 seconds.

Refresh the dashboard and select the Prometheus data source when Grafana asks for one.

## Destroy the deployment

```bash
pulumi destroy
```

Remove the stack after the resources are deleted:

```bash
pulumi stack rm dev
```

## Upload to GitHub

Create an empty GitHub repository, then run:

```bash
git init
git add .
git commit -m "Add monitoring to Pulumi Guestbook application"
git branch -M main
git remote add origin YOUR\\\_GITHUB\\\_REPOSITORY\\\_URL
git push -u origin main
```

Do not commit a real Grafana password. The `.gitignore` file ignores normal Pulumi stack configuration files.

## Before submitting the assignment

Run the project once on your Kubernetes cluster before submitting it. Keep the following proof with your submission or demonstration:

1. A screenshot of `pulumi stack output` showing `frontendUrl` and `grafanaUrl`.
2. A screenshot of the Guestbook application working.
3. A screenshot of the Prometheus **Targets** page showing the frontend and Redis targets as `UP`.
4. A screenshot of the **Guestbook Application Monitoring** dashboard in Grafana.
5. The GitHub repository link or the project ZIP file.

The Grafana URL from Minikube works only on the computer running Minikube. Use screenshots or a live demonstration when the reviewer cannot open that local URL.

## Requirement checklist

* Prometheus is deployed with Pulumi and Helm.
* Grafana is deployed with Pulumi and Helm.
* Grafana is exposed as NodePort on Minikube.
* Grafana is exposed as LoadBalancer on cloud Kubernetes.
* Frontend monitoring uses a ServiceMonitor and Blackbox Exporter.
* Redis backend monitoring uses a ServiceMonitor and Redis Exporter.
* Kubernetes CPU and memory metrics are collected.
* Grafana URL and credentials are Pulumi outputs.
* Prometheus verification steps are included.
* A basic Grafana dashboard is included.

## Main software versions

* Pulumi Kubernetes provider: `4.28.0`
* Pulumi SDK: `3.228.0`
* kube-prometheus-stack Helm chart: `87.16.0`
* Prometheus Blackbox Exporter: `0.28.0`
* Redis Exporter: `1.86.0`

## References

* Pulumi Kubernetes Guestbook example: https://github.com/pulumi/examples/tree/master/kubernetes-ts-guestbook/simple
* Pulumi Helm Release documentation: https://www.pulumi.com/registry/packages/kubernetes/api-docs/helm/v3/release/
* kube-prometheus-stack chart: https://github.com/prometheus-community/helm-charts/tree/main/charts/kube-prometheus-stack
* Prometheus Operator ServiceMonitor guide: https://prometheus-operator.dev/docs/developer/getting-started/
* Blackbox Exporter: https://github.com/prometheus/blackbox\_exporter
* Redis Exporter: https://github.com/oliver006/redis\_exporter
* **## Deployment Proof**
* 
* The following screenshots show the application and monitoring stack running successfully.
* 
* \### Guestbook Application
* 
* !\[Guestbook Application](screenshots/01-guestbook-application.png)
* 
* \### Grafana Dashboard
* 
* !\[Grafana Dashboard](screenshots/02-grafana-dashboard.png)
* 
* \### Prometheus Frontend Targets
* 
* !\[Prometheus Frontend Targets](screenshots/03-prometheus-frontend-targets.png)
* 
* \### Prometheus Redis Targets
* 
* !\[Prometheus Redis Targets](screenshots/04-prometheus-redis-targets.png)
* 
* \### Prometheus Probe Query
* 
* !\[Prometheus Probe Success](screenshots/05-prometheus-probe-success.png)
* 
* \### ServiceMonitor Resources
* 
* !\[ServiceMonitor Resources](screenshots/06-servicemonitors.png)
* 
* \### Pulumi Deployment Output
* 
* !\[Pulumi Stack Output](screenshots/07-pulumi-stack-output.png)
* 
* \### Kubernetes Pods
* 
* !\[Kubernetes Pods](screenshots/08-kubernetes-pods.png)

