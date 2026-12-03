{{/*
Expand the name of the chart.
*/}}
{{- define "ovis.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{/*
Fully qualified app name (used for labels).
*/}}
{{- define "ovis.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- .Chart.Name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{/*
Common labels.
*/}}
{{- define "ovis.labels" -}}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version }}
app.kubernetes.io/name: {{ include "ovis.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end -}}

{{/*
Selector labels (stable across upgrades).
*/}}
{{- define "ovis.selectorLabels" -}}
app.kubernetes.io/name: {{ include "ovis.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}

{{/* Preserve the supplied OIDC Secret key contract. */}}
{{- define "ovis.oidcSecret" -}}
{{- default (printf "%s-oidc" (include "ovis.fullname" .)) .Values.keycloak.existingSecret -}}
{{- end -}}

{{- define "ovis.keycloakCredentials" -}}
{{- default (printf "%s-keycloak-credentials" (include "ovis.fullname" .)) .Values.keycloak.credentialsSecret -}}
{{- end -}}

{{- define "ovis.keycloakUrl" -}}
{{- if .Values.keycloak.enabled -}}
http://keycloak:8080/keycloak
{{- else -}}
{{- required "keycloak.url is required for external Keycloak" .Values.keycloak.url | trimSuffix "/" -}}
{{- end -}}
{{- end -}}

{{- define "ovis.keycloakIssuer" -}}
{{- if .Values.keycloak.enabled -}}
{{- printf "%s/keycloak/realms/%s" (.Values.publicOrigin | trimSuffix "/") .Values.keycloak.realm -}}
{{- else -}}
{{- required "keycloak.issuer is required for external Keycloak" .Values.keycloak.issuer -}}
{{- end -}}
{{- end -}}

{{/* A real database ping, using the component's existing Node image. */}}
{{- define "ovis.waitForMongo" -}}
- name: wait-for-mongodb
  image: "{{ .image.registry }}/{{ .image.repository }}:{{ .image.tag }}"
  imagePullPolicy: {{ .root.Values.imagePullPolicy }}
  command:
    - node
    - -e
    - |
      const { MongoClient } = require('mongodb');
      (async () => {
        for (let attempt = 0; attempt < 120; attempt++) {
          const client = new MongoClient('mongodb://ovis-backend-database-mongodb:27017', { serverSelectionTimeoutMS: 2000 });
          try { await client.connect(); await client.db('admin').command({ping: 1}); await client.close(); return; }
          catch { await client.close(); await new Promise(resolve => setTimeout(resolve, 2000)); }
        }
        process.exit(1);
      })().catch(() => process.exit(1));
  securityContext:
    allowPrivilegeEscalation: false
{{- end -}}
