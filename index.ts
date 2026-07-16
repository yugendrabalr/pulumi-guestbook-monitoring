import * as fs from "fs";
import * as path from "path";
import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";

const config = new pulumi.Config();

const isMinikube = config.getBoolean("isMinikube") ?? true;
const nodeAddress = config.get("nodeAddress") ?? "localhost";
const appNamespaceName = config.get("appNamespace") ?? "guestbook";
const monitoringNamespaceName = config.get("monitoringNamespace") ?? "monitoring";
const grafanaAdminUserValue = "admin";
const grafanaAdminPasswordValue =
    config.getSecret("grafanaAdminPassword") ?? pulumi.secret("guestbook-admin");

const frontendNodePort = 30080;
const grafanaNodePort = 30030;
const monitoringReleaseName = "guestbook-monitoring";
const grafanaServiceName = `${monitoringReleaseName}-grafana`;
const prometheusServiceName = `${monitoringReleaseName}-prometheus`;

const appNamespace = new k8s.core.v1.Namespace("guestbook-namespace", {
    metadata: {
        name: appNamespaceName,
        labels: {
            "app.kubernetes.io/part-of": "guestbook",
        },
    },
});

const monitoringNamespace = new k8s.core.v1.Namespace("monitoring-namespace", {
    metadata: {
        name: monitoringNamespaceName,
        labels: {
            "app.kubernetes.io/part-of": "guestbook-monitoring",
        },
    },
});

// Prometheus and Grafana are installed with the kube-prometheus-stack Helm chart.
const monitoringStack = new k8s.helm.v3.Release("monitoring-stack", {
    name: monitoringReleaseName,
    chart: "kube-prometheus-stack",
    version: "87.16.1",
    namespace: monitoringNamespaceName,
    repositoryOpts: {
        repo: "https://prometheus-community.github.io/helm-charts",
    },
    values: {
        fullnameOverride: monitoringReleaseName,
        alertmanager: {
            enabled: false,
        },
        grafana: {
            enabled: true,
            fullnameOverride: grafanaServiceName,
            adminUser: grafanaAdminUserValue,
            adminPassword: grafanaAdminPasswordValue,
            service: {
                type: isMinikube ? "NodePort" : "LoadBalancer",
                nodePort: isMinikube ? grafanaNodePort : undefined,
            },
            sidecar: {
                dashboards: {
                    enabled: true,
                    searchNamespace: "ALL",
                    label: "grafana_dashboard",
                    labelValue: "1",
                },
            },
            defaultDashboardsEnabled: true,
        },
        prometheus: {
            enabled: true,
            prometheusSpec: {
                scrapeInterval: "15s",
                evaluationInterval: "15s",
                serviceMonitorSelectorNilUsesHelmValues: false,
                serviceMonitorSelector: {},
                serviceMonitorNamespaceSelector: {},
                podMonitorSelectorNilUsesHelmValues: false,
                podMonitorSelector: {},
                podMonitorNamespaceSelector: {},
                retention: "7d",
            },
        },
        kubeEtcd: {
            enabled: false,
        },
        kubeControllerManager: {
            enabled: false,
        },
        kubeScheduler: {
            enabled: false,
        },
    },
}, {
    dependsOn: [monitoringNamespace],
});

// Blackbox Exporter checks the real HTTP endpoint inside every frontend pod.
const blackboxConfig = new k8s.core.v1.ConfigMap("blackbox-config", {
    metadata: {
        name: "blackbox-config",
        namespace: appNamespaceName,
    },
    data: {
        "blackbox.yml": `modules:
  http_2xx:
    prober: http
    timeout: 5s
    http:
      preferred_ip_protocol: ip4
      valid_http_versions:
        - HTTP/1.1
        - HTTP/2.0
`,
    },
}, {
    dependsOn: [appNamespace],
});

const redisLeaderLabels = {
    app: "redis-leader",
    "app.kubernetes.io/name": "redis-leader",
    "app.kubernetes.io/part-of": "guestbook",
};

const redisLeaderDeployment = new k8s.apps.v1.Deployment("redis-leader", {
    metadata: {
        name: "redis-leader",
        namespace: appNamespaceName,
        labels: redisLeaderLabels,
    },
    spec: {
        replicas: 1,
        selector: {
            matchLabels: {
                app: redisLeaderLabels.app,
            },
        },
        template: {
            metadata: {
                labels: redisLeaderLabels,
            },
            spec: {
                containers: [
                    {
                        name: "redis-leader",
                        image: "redis:7.4-alpine",
                        resources: {
                            requests: {
                                cpu: "100m",
                                memory: "100Mi",
                            },
                            limits: {
                                cpu: "500m",
                                memory: "256Mi",
                            },
                        },
                        ports: [
                            {
                                name: "redis",
                                containerPort: 6379,
                            },
                        ],
                    },
                    {
                        name: "redis-exporter",
                        image: "ghcr.io/oliver006/redis_exporter:v1.86.0",
                        env: [
                            {
                                name: "REDIS_ADDR",
                                value: "redis://127.0.0.1:6379",
                            },
                        ],
                        ports: [
                            {
                                name: "metrics",
                                containerPort: 9121,
                            },
                        ],
                        resources: {
                            requests: {
                                cpu: "20m",
                                memory: "32Mi",
                            },
                            limits: {
                                cpu: "100m",
                                memory: "64Mi",
                            },
                        },
                    },
                ],
            },
        },
    },
}, {
    dependsOn: [appNamespace],
});

const redisLeaderService = new k8s.core.v1.Service("redis-leader", {
    metadata: {
        name: "redis-leader",
        namespace: appNamespaceName,
        labels: {
            app: "redis-leader",
            monitoring: "guestbook-redis",
        },
    },
    spec: {
        selector: {
            app: "redis-leader",
        },
        ports: [
            {
                name: "redis",
                port: 6379,
                targetPort: "redis",
            },
            {
                name: "metrics",
                port: 9121,
                targetPort: "metrics",
            },
        ],
    },
}, {
    dependsOn: [redisLeaderDeployment],
});

const redisReplicaLabels = {
    app: "redis-replica",
    "app.kubernetes.io/name": "redis-replica",
    "app.kubernetes.io/part-of": "guestbook",
};

const redisReplicaDeployment = new k8s.apps.v1.Deployment("redis-replica", {
    metadata: {
        name: "redis-replica",
        namespace: appNamespaceName,
        labels: redisReplicaLabels,
    },
    spec: {
        replicas: 2,
        selector: {
            matchLabels: {
                app: redisReplicaLabels.app,
            },
        },
        template: {
            metadata: {
                labels: redisReplicaLabels,
            },
            spec: {
                containers: [
                    {
                        name: "replica",
                        image: "pulumi/guestbook-redis-replica",
                        env: [
                            {
                                name: "GET_HOSTS_FROM",
                                value: "dns",
                            },
                        ],
                        ports: [
                            {
                                name: "redis",
                                containerPort: 6379,
                            },
                        ],
                        resources: {
                            requests: {
                                cpu: "100m",
                                memory: "100Mi",
                            },
                            limits: {
                                cpu: "500m",
                                memory: "256Mi",
                            },
                        },
                    },
                    {
                        name: "redis-exporter",
                        image: "ghcr.io/oliver006/redis_exporter:v1.86.0",
                        env: [
                            {
                                name: "REDIS_ADDR",
                                value: "redis://127.0.0.1:6379",
                            },
                        ],
                        ports: [
                            {
                                name: "metrics",
                                containerPort: 9121,
                            },
                        ],
                        resources: {
                            requests: {
                                cpu: "20m",
                                memory: "32Mi",
                            },
                            limits: {
                                cpu: "100m",
                                memory: "64Mi",
                            },
                        },
                    },
                ],
            },
        },
    },
}, {
    dependsOn: [redisLeaderService],
});

const redisReplicaService = new k8s.core.v1.Service("redis-replica", {
    metadata: {
        name: "redis-replica",
        namespace: appNamespaceName,
        labels: {
            app: "redis-replica",
            monitoring: "guestbook-redis",
        },
    },
    spec: {
        selector: {
            app: "redis-replica",
        },
        ports: [
            {
                name: "redis",
                port: 6379,
                targetPort: "redis",
            },
            {
                name: "metrics",
                port: 9121,
                targetPort: "metrics",
            },
        ],
    },
}, {
    dependsOn: [redisReplicaDeployment],
});

const frontendLabels = {
    app: "frontend",
    "app.kubernetes.io/name": "frontend",
    "app.kubernetes.io/part-of": "guestbook",
};

const frontendDeployment = new k8s.apps.v1.Deployment("frontend", {
    metadata: {
        name: "frontend",
        namespace: appNamespaceName,
        labels: frontendLabels,
    },
    spec: {
        replicas: 3,
        selector: {
            matchLabels: {
                app: frontendLabels.app,
            },
        },
        template: {
            metadata: {
                labels: frontendLabels,
            },
            spec: {
                containers: [
                    {
                        name: "frontend",
                        image: "pulumi/guestbook-php-redis",
                        env: [
                            {
                                name: "GET_HOSTS_FROM",
                                value: "dns",
                            },
                        ],
                        ports: [
                            {
                                name: "http",
                                containerPort: 80,
                            },
                        ],
                        resources: {
                            requests: {
                                cpu: "100m",
                                memory: "100Mi",
                            },
                            limits: {
                                cpu: "500m",
                                memory: "256Mi",
                            },
                        },
                        readinessProbe: {
                            httpGet: {
                                path: "/",
                                port: "http",
                            },
                            initialDelaySeconds: 5,
                            periodSeconds: 10,
                        },
                    },
                    {
                        name: "blackbox-exporter",
                        image: "quay.io/prometheus/blackbox-exporter:v0.28.0",
                        args: ["--config.file=/config/blackbox.yml"],
                        ports: [
                            {
                                name: "metrics",
                                containerPort: 9115,
                            },
                        ],
                        volumeMounts: [
                            {
                                name: "blackbox-config",
                                mountPath: "/config",
                                readOnly: true,
                            },
                        ],
                        resources: {
                            requests: {
                                cpu: "20m",
                                memory: "32Mi",
                            },
                            limits: {
                                cpu: "100m",
                                memory: "64Mi",
                            },
                        },
                    },
                ],
                volumes: [
                    {
                        name: "blackbox-config",
                        configMap: {
                            name: blackboxConfig.metadata.name,
                        },
                    },
                ],
            },
        },
    },
}, {
    dependsOn: [redisReplicaService, blackboxConfig],
});

const frontendService = new k8s.core.v1.Service("frontend", {
    metadata: {
        name: "frontend",
        namespace: appNamespaceName,
        labels: {
            app: "frontend",
            monitoring: "guestbook-frontend",
        },
    },
    spec: {
        type: isMinikube ? "NodePort" : "LoadBalancer",
        selector: {
            app: "frontend",
        },
        ports: [
            {
                name: "http",
                port: 80,
                targetPort: "http",
                nodePort: isMinikube ? frontendNodePort : undefined,
            },
        ],
    },
}, {
    dependsOn: [frontendDeployment],
});

// Internal service for the Blackbox Exporter sidecar. This keeps port 9115
// inside the cluster instead of exposing it through the public frontend service.
const frontendMetricsService = new k8s.core.v1.Service("frontend-metrics", {
    metadata: {
        name: "frontend-metrics",
        namespace: appNamespaceName,
        labels: {
            app: "frontend-metrics",
            monitoring: "guestbook-frontend",
        },
    },
    spec: {
        selector: {
            app: "frontend",
        },
        ports: [
            {
                name: "metrics",
                port: 9115,
                targetPort: "metrics",
            },
        ],
    },
}, {
    dependsOn: [frontendDeployment],
});

// ServiceMonitor for the Redis leader and replica exporter sidecars.
const redisServiceMonitor = new k8s.apiextensions.CustomResource("redis-service-monitor", {
    apiVersion: "monitoring.coreos.com/v1",
    kind: "ServiceMonitor",
    metadata: {
        name: "guestbook-redis",
        namespace: appNamespaceName,
        labels: {
            "app.kubernetes.io/part-of": "guestbook-monitoring",
        },
    },
    spec: {
        jobLabel: "app",
        namespaceSelector: {
            matchNames: [appNamespaceName],
        },
        selector: {
            matchLabels: {
                monitoring: "guestbook-redis",
            },
        },
        endpoints: [
            {
                port: "metrics",
                path: "/metrics",
                interval: "15s",
                scrapeTimeout: "10s",
            },
        ],
    },
}, {
    dependsOn: [monitoringStack, redisLeaderService, redisReplicaService],
});

// ServiceMonitor for the frontend. Prometheus calls Blackbox Exporter on each
// frontend pod, and the exporter checks the application on localhost port 80.
const frontendServiceMonitor = new k8s.apiextensions.CustomResource("frontend-service-monitor", {
    apiVersion: "monitoring.coreos.com/v1",
    kind: "ServiceMonitor",
    metadata: {
        name: "guestbook-frontend",
        namespace: appNamespaceName,
        labels: {
            "app.kubernetes.io/part-of": "guestbook-monitoring",
        },
    },
    spec: {
        jobLabel: "app",
        namespaceSelector: {
            matchNames: [appNamespaceName],
        },
        selector: {
            matchLabels: {
                monitoring: "guestbook-frontend",
            },
        },
        endpoints: [
            {
                port: "metrics",
                path: "/probe",
                interval: "15s",
                scrapeTimeout: "10s",
                params: {
                    module: ["http_2xx"],
                    target: ["http://127.0.0.1:80/"],
                },
            },
        ],
    },
}, {
    dependsOn: [monitoringStack, frontendMetricsService],
});

// Grafana automatically loads ConfigMaps that have the grafana_dashboard label.
const dashboardTemplate = fs.readFileSync(
    path.join(__dirname, "dashboard", "guestbook-dashboard.json"),
    "utf8",
);
const dashboardJson = dashboardTemplate.replaceAll("__APP_NAMESPACE__", appNamespaceName);

const guestbookDashboard = new k8s.core.v1.ConfigMap("guestbook-dashboard", {
    metadata: {
        name: "guestbook-dashboard",
        namespace: appNamespaceName,
        labels: {
            grafana_dashboard: "1",
        },
    },
    data: {
        "guestbook-dashboard.json": dashboardJson,
    },
}, {
    dependsOn: [monitoringStack, frontendServiceMonitor, redisServiceMonitor],
});

const frontendCloudUrl = frontendService.status.apply((status) => {
    const ingress = status.loadBalancer?.ingress?.[0];
    const address = ingress?.hostname ?? ingress?.ip;
    return address ? `http://${address}` : "LoadBalancer address is pending";
});

// For Minikube, Grafana uses the fixed NodePort URL below. Avoid reading the
// Helm-created Service during preview because it does not exist until deployment.
const grafanaCloudUrl = pulumi.output(
    `Run kubectl get svc -n ${monitoringNamespaceName} ${grafanaServiceName} to find the LoadBalancer address`,
);

export const frontendUrl = isMinikube
    ? `http://${nodeAddress}:${frontendNodePort}`
    : frontendCloudUrl;

export const grafanaUrl = isMinikube
    ? `http://${nodeAddress}:${grafanaNodePort}`
    : grafanaCloudUrl;

export const grafanaAdminUser = grafanaAdminUserValue;
export const grafanaAdminPassword = grafanaAdminPasswordValue;
export const grafanaService = grafanaServiceName;
export const prometheusService = prometheusServiceName;
export const applicationNamespace = appNamespace.metadata.name;
export const monitoringNamespaceOutput = monitoringNamespace.metadata.name;
export const grafanaPortForwardCommand =
    `kubectl port-forward -n ${monitoringNamespaceName} svc/${grafanaServiceName} 3000:80`;
export const prometheusPortForwardCommand =
    `kubectl port-forward -n ${monitoringNamespaceName} svc/${prometheusServiceName} 9090:9090`;
export const frontendPortForwardCommand =
    `kubectl port-forward -n ${appNamespaceName} svc/frontend 8080:80`;
export const dashboardName = "Guestbook Application Monitoring";
export const dashboardConfigMap = guestbookDashboard.metadata.name;
