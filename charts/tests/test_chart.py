"""Offline Helm contracts: wiring between workloads, storage and identity modes.

Run: HELM=/path/to/helm python -m unittest discover -s charts/tests -v
Requires Helm and PyYAML (requirements.txt). No cluster or Docker daemon needed.
"""
import base64
import json
import os
from pathlib import Path
import subprocess
import unittest

import yaml

ROOT = Path(__file__).resolve().parents[2]
CHARTS = ROOT / 'charts'
HELM = os.environ.get('HELM', 'helm')


class UniqueLoader(yaml.SafeLoader):
    """Reject duplicate keys that otherwise silently hide template errors."""


def unique_mapping(loader, node, deep=False):
    result = {}
    for key_node, value_node in node.value:
        key = loader.construct_object(key_node, deep=deep)
        if key in result:
            raise ValueError(f'Duplicate YAML key: {key}')
        result[key] = loader.construct_object(value_node, deep=deep)
    return result


UniqueLoader.add_constructor(yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, unique_mapping)


def render(*args, success=True):
    result = subprocess.run(
        [HELM, 'template', 'chart-check', str(CHARTS / 'ovis'), '-n', 'ovis-demo', *args],
        text=True, encoding='utf-8', capture_output=True, check=False,
    )
    if not success:
        if result.returncode == 0:
            raise AssertionError('Invalid configuration unexpectedly rendered')
        return result.stderr
    if result.returncode:
        raise AssertionError(result.stderr)
    docs = [doc for doc in yaml.load_all(result.stdout, Loader=UniqueLoader) if doc]
    keyed = {(doc['kind'], doc['metadata']['name']): doc for doc in docs}
    if len(keyed) != len(docs):
        raise AssertionError('Duplicate Kubernetes object identity')
    return keyed


def container(docs, component):
    return docs['Deployment', f'ovis-{component}']['spec']['template']['spec']['containers'][0]


def env(component):
    return {entry['name']: entry for entry in component.get('env', [])}


class ChartTests(unittest.TestCase):
    def assert_wiring(self, docs, external_secrets=()):
        pods = [doc['spec']['template'] for (kind, _), doc in docs.items()
                if kind in ('Deployment', 'StatefulSet')]
        for (kind, name), doc in docs.items():
            if kind == 'Service':
                selector = doc['spec'].get('selector', {})
                matches = [pod for pod in pods if all(pod['metadata']['labels'].get(k) == v
                                                      for k, v in selector.items())]
                self.assertEqual(len(matches), 1, name)
                ports = [port for c in matches[0]['spec']['containers'] for port in c.get('ports', [])]
                for port in doc['spec']['ports']:
                    target = port['targetPort']
                    self.assertTrue(any(target in (p['containerPort'], p.get('name')) for p in ports), name)
            if kind not in ('Deployment', 'StatefulSet'):
                continue
            pod = doc['spec']['template']['spec']
            claim_templates = {claim['metadata']['name'] for claim in doc['spec'].get('volumeClaimTemplates', [])}
            volumes = {volume['name']: volume for volume in pod.get('volumes', [])}
            for volume in volumes.values():
                if 'persistentVolumeClaim' in volume:
                    self.assertIn(('PersistentVolumeClaim', volume['persistentVolumeClaim']['claimName']), docs)
                if 'configMap' in volume:
                    self.assertIn(('ConfigMap', volume['configMap']['name']), docs)
            for c in pod['containers'] + pod.get('initContainers', []):
                names = [entry['name'] for entry in c.get('env', [])]
                self.assertEqual(len(names), len(set(names)), name)
                for entry in c.get('env', []):
                    if 'value' in entry:
                        self.assertIsInstance(entry['value'], str, entry['name'])
                    ref = entry.get('valueFrom', {}).get('secretKeyRef')
                    if ref and ref['name'] not in external_secrets:
                        secret = docs['Secret', ref['name']]
                        self.assertIn(ref['key'], secret['data'])
                for mount in c.get('volumeMounts', []):
                    self.assertIn(mount['name'], set(volumes) | claim_templates, name)

    def test_default_and_demo_are_self_contained(self):
        for args in [(), ('-f', str(CHARTS / 'values-demo.yaml'))]:
            with self.subTest(args=args):
                docs = render(*args)
                self.assert_wiring(docs)
                self.assertEqual(docs['Service', 'ovis-backend-apollo']['spec']['ports'][0]['port'], 4001)
                self.assertEqual(docs['Service', 'express-auth']['spec']['ports'][0]['port'], 5000)
                self.assertEqual(env(container(docs, 'apollo'))['OVIS_IMPORT_MODE']['value'], 'demo')
                self.assertIn('readinessProbe', container(docs, 'import'))
                self.assertNotIn('volumeMounts', container(docs, 'frontend'))
                self.assertNotIn('volumeMounts', container(docs, 'import'))
                for (kind, _), doc in docs.items():
                    claims = [doc] if kind == 'PersistentVolumeClaim' else doc.get('spec', {}).get('volumeClaimTemplates', [])
                    for claim in claims:
                        self.assertEqual(claim['spec']['accessModes'], ['ReadWriteOnce'])
                        self.assertNotIn('storageClassName', claim['spec'])

    def test_bundled_login_realm_and_credentials(self):
        docs = render('-f', str(CHARTS / 'values-demo-login.yaml'))
        self.assert_wiring(docs)
        for component in ('frontend', 'apollo'):
            self.assertEqual(env(container(docs, component))['PUBLIC_LOGIN_ENABLED']['value'], 'true')
        realm = json.loads(docs['ConfigMap', 'ovis-keycloak-realm']['data']['ovis-realm.json'])
        self.assertEqual(realm['users'][0]['username'], '${OVIS_ROOT_USERNAME}')
        self.assertEqual(realm['users'][0]['credentials'][0]['value'], '${OVIS_ROOT_PASSWORD}')
        self.assertTrue(realm['clients'][0]['directAccessGrantsEnabled'])
        self.assertEqual(realm['clients'][0]['secret'], '${KEYCLOAK_CLIENT_SECRET}')
        self.assertTrue(realm['clients'][1]['serviceAccountsEnabled'])
        roles = realm['users'][1]['clientRoles']['realm-management']
        self.assertIn('manage-users', roles)
        credentials = docs['Secret', 'ovis-keycloak-credentials']
        self.assertEqual(credentials['metadata']['annotations']['helm.sh/resource-policy'], 'keep')
        self.assertGreaterEqual(len(base64.b64decode(credentials['data']['rootPassword'])), 32)
        self.assertEqual(env(container(docs, 'apollo'))['KEYCLOAK_ISSUER']['value'],
                         'http://localhost:8088/keycloak/realms/ovis')

    def test_external_keycloak_removes_only_provider_resources(self):
        docs = render('-f', str(CHARTS / 'values-external-keycloak.example.yaml'))
        self.assert_wiring(docs, external_secrets=['ovis-oidc'])
        self.assertFalse(any('keycloak' in name or 'postgresql' in name for _, name in docs))
        self.assertNotIn(('Secret', 'ovis-oidc'), docs)
        for component in ('apollo', 'auth'):
            self.assertEqual(env(container(docs, component))['KEYCLOAK_URL']['value'], 'https://keycloak.example.org')
        self.assertNotIn('proxy_pass http://keycloak:', docs['ConfigMap', 'ovis-gateway']['data']['default.conf'])

    def test_existing_builtin_credentials_are_not_regenerated(self):
        docs = render('--set', 'keycloak.existingSecret=existing-oidc,keycloak.credentialsSecret=existing-bootstrap')
        self.assert_wiring(docs, external_secrets=['existing-oidc', 'existing-bootstrap'])
        self.assertFalse(any(kind == 'Secret' for kind, _ in docs))

    def test_mongo_ephemeral_and_mixed_storage(self):
        for values in ('mongodb.persistence.data.enabled=false,mongodb.persistence.configdb.enabled=false',
                       'mongodb.persistence.configdb.enabled=false'):
            docs = render('--set', values)
            self.assert_wiring(docs)
            mongo = docs['StatefulSet', 'ovis-mongodb']
            self.assertEqual(len(mongo['spec'].get('volumeClaimTemplates', [])), 1 if values.count('false') == 1 else 0)

    def test_ingress_public_origin_and_pull_secrets(self):
        docs = render('--set', 'ingress.enabled=true,ingress.host=ovis.example.org,publicOrigin=https://ovis.example.org',
                      '--set', 'imagePullSecrets[0].name=registry-credentials')
        self.assert_wiring(docs)
        self.assertIn(('Ingress', 'ovis'), docs)
        self.assertEqual(env(container(docs, 'apollo'))['KEYCLOAK_ISSUER']['value'],
                         'https://ovis.example.org/keycloak/realms/ovis')
        gateway = docs['ConfigMap', 'ovis-gateway']['data']['default.conf']
        self.assertIn('proxy_set_header X-Forwarded-Proto https;', gateway)
        for (kind, _), doc in docs.items():
            if kind in ('Deployment', 'StatefulSet'):
                self.assertEqual(doc['spec']['template']['spec']['imagePullSecrets'], [{'name': 'registry-credentials'}])

    def test_mongodb_initialization_matches_compose(self):
        expected = (ROOT / 'Backend/MongoDB/initdb.js').read_text(encoding='utf-8')
        actual = render()['ConfigMap', 'ovis-initdb']['data']['initdb.js']
        self.assertEqual(actual.rstrip(), expected.rstrip())

    def test_invalid_modes_fail_before_install(self):
        cases = [
            ('keycloak.enabled=false', 'existingSecret'),
            ('frontend.env.PUBLIC_LOGIN_ENABLED=true', 'must match'),
            ('import.importMode=credos', 'Non-demo imports require'),
            ('mongodb.replicaCount=2', 'replicaCount'),
            ('publicOrigin=https://example.org/path', 'publicOrigin'),
        ]
        for values, error in cases:
            with self.subTest(values=values):
                self.assertIn(error, render('--set-string' if 'PUBLIC_LOGIN' in values else '--set', values, success=False))


if __name__ == '__main__':
    unittest.main()
