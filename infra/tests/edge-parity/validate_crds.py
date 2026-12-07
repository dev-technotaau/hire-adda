"""Check Kubernetes manifests against the schemas of the CRDs they use.

The new front door's resources (Envoy Gateway, Gateway API, cert-manager) are
custom resources, so `kubectl --dry-run=client` can't check them and a typo
would only show up as a status condition after Argo CD applied it. This checks
each document against its CRD's openAPIV3Schema: required fields, types, enums,
patterns and unknown fields (which the API server would silently drop).
x-kubernetes-validations (CEL) rules are not evaluated.

Usage:
  python validate_crds.py <dir with CRD yaml files> <manifest.yaml>...

The CI job "Edge config check" (.github/workflows/ci.yml) downloads the CRDs of
the pinned versions and runs this on infra/k8s/gateway/*.yaml. Documents whose
kind has no CRD in the directory (Deployments, Services...) are skipped.
"""
import glob
import os
import sys

import jsonschema
import yaml


def load_schemas(crd_dir):
    schemas = {}
    for path in glob.glob(os.path.join(crd_dir, '*.yaml')):
        text = open(path, encoding='utf-8').read()
        # Helm-templated CRD files wrap the documents in {{ if }} lines.
        text = '\n'.join(line for line in text.splitlines() if not line.strip().startswith('{{'))
        for doc in yaml.safe_load_all(text):
            if not doc or doc.get('kind') != 'CustomResourceDefinition':
                continue
            group, kind = doc['spec']['group'], doc['spec']['names']['kind']
            for version in doc['spec']['versions']:
                if version.get('served'):
                    schemas[(f"{group}/{version['name']}", kind)] = version['schema']['openAPIV3Schema']
    return schemas


def to_json_schema(node):
    """openAPIV3 to JSON Schema: int-or-string and nullable."""
    if isinstance(node, dict):
        node = dict(node)
        if node.get('x-kubernetes-int-or-string'):
            node.pop('type', None)
            node['anyOf'] = [{'type': 'integer'}, {'type': 'string'}]
        if node.get('nullable') and 'type' in node:
            node['type'] = [node['type'], 'null']
        return {key: to_json_schema(value) for key, value in node.items()}
    if isinstance(node, list):
        return [to_json_schema(item) for item in node]
    return node


def unknown_fields(obj, schema, path, out):
    if schema.get('x-kubernetes-preserve-unknown-fields'):
        return
    if isinstance(obj, dict):
        props = schema.get('properties')
        extra = schema.get('additionalProperties')
        for key, value in obj.items():
            if props is not None and key in props:
                unknown_fields(value, props[key], f'{path}.{key}', out)
            elif isinstance(extra, dict):
                unknown_fields(value, extra, f'{path}.{key}', out)
            elif extra is True:
                continue
            elif props is not None:
                if path == '' and key in ('apiVersion', 'kind', 'metadata'):
                    continue
                out.append(f'unknown field {path}.{key}')
    elif isinstance(obj, list) and isinstance(schema.get('items'), dict):
        for index, value in enumerate(obj):
            unknown_fields(value, schema['items'], f'{path}[{index}]', out)


def main(argv):
    if len(argv) < 3:
        print(__doc__)
        return 2
    schemas = load_schemas(argv[1])
    if not schemas:
        print(f'no CRDs found in {argv[1]}')
        return 2
    failed = checked = 0
    for path in argv[2:]:
        with open(path, encoding='utf-8') as handle:
            documents = list(yaml.safe_load_all(handle))
        for index, doc in enumerate(documents):
            if not doc:
                continue
            key = (doc.get('apiVersion'), doc.get('kind'))
            name = f"{path}#{index} {doc.get('kind')}/{doc.get('metadata', {}).get('name')}"
            schema = schemas.get(key)
            if schema is None:
                continue
            checked += 1
            errors = [
                f"{'/'.join(map(str, error.absolute_path))}: {error.message[:300]}"
                for error in jsonschema.Draft7Validator(to_json_schema(schema)).iter_errors(doc)
            ]
            unknown_fields(doc, schema, '', errors)
            if errors:
                failed += 1
                print(f'FAIL {name}')
                for error in errors:
                    print(f'    {error}')
            else:
                print(f'ok   {name}')
    print(f'{checked} checked, {failed} failed')
    return 1 if failed or not checked else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
