"""Exercise rendered Kubernetes policy traffic semantics and private temp mounts."""
import ipaddress
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

CHART = Path(__file__).resolve().parents[2] / "deploy/helm/studentkare"
pytestmark = pytest.mark.skipif(shutil.which("helm") is None, reason="Helm required for rendered policy tests")


def render(*settings):
    args = [shutil.which("helm"), "template", "runtime", str(CHART), "-n", "studentkare",
            "-f", str(CHART / "values/production.yaml"),
            "--set", "backend.image.tag=sha-test,frontend.image.tag=sha-test",
            "--set", "backend.secrets.ALERTMANAGER_WEBHOOK_SECRET=test",
            "--set", "alertmanager.config.global.slack_api_url=https://hooks.slack.test/test"]
    for setting in settings:
        args.extend(["--set-json", setting])
    output = subprocess.check_output(args, text=True)  # noqa: S603 — fixed Helm argv, synthetic test settings
    return [item for item in yaml.safe_load_all(output) if item]


def labels_match(selector, labels):
    if any(labels.get(key) != value for key, value in selector.get("matchLabels", {}).items()):
        return False
    for expression in selector.get("matchExpressions", []):
        assert expression["operator"] == "In"
        if labels.get(expression["key"]) not in expression["values"]:
            return False
    return True


def peer_matches(peer, endpoint, policy_namespace):
    namespace, labels, address = endpoint
    if "ipBlock" in peer:
        block = peer["ipBlock"]
        return (ipaddress.ip_address(address) in ipaddress.ip_network(block["cidr"])
                and not any(ipaddress.ip_address(address) in ipaddress.ip_network(item)
                            for item in block.get("except", [])))
    if "namespaceSelector" in peer:
        if not labels_match(peer["namespaceSelector"], {"kubernetes.io/metadata.name": namespace}):
            return False
    elif namespace != policy_namespace:
        return False
    return labels_match(peer.get("podSelector", {}), labels)


def direction_allowed(policies, endpoint, peer_endpoint, direction, port, protocol="TCP"):
    namespace, labels, _ = endpoint
    selected = [p for p in policies if p["metadata"]["namespace"] == namespace
                and labels_match(p["spec"]["podSelector"], labels)
                and direction.title() in p["spec"]["policyTypes"]]
    if not selected:
        return True
    for policy in selected:
        for rule in policy["spec"].get(direction) or []:
            peers = rule.get("from" if direction == "ingress" else "to", [])
            ports = rule.get("ports", [])
            if ((not ports or any(p["port"] == port and p.get("protocol", "TCP") == protocol for p in ports))
                    and (not peers or any(peer_matches(p, peer_endpoint, namespace) for p in peers))):
                return True
    return False


def endpoint(app, namespace="studentkare", address="10.1.0.2"):
    return namespace, {"app": app}, address


def policies(documents):
    return [d for d in documents if d["kind"] == "NetworkPolicy"]


def test_api_scanner_dns_and_monitoring_paths_allow_only_intended_pods_and_ports():
    rules = policies(render())
    backend, frontend, unrelated = endpoint("studentkare-backend"), endpoint("studentkare-frontend"), endpoint("unrelated")
    assert direction_allowed(rules, frontend, backend, "egress", 8000)
    assert direction_allowed(rules, backend, frontend, "ingress", 8000)
    assert not direction_allowed(rules, backend, unrelated, "ingress", 8000)
    assert not direction_allowed(rules, frontend, backend, "egress", 6432)
    for app in ("studentkare-backend", "studentkare-worker", "studentkare-document-worker"):
        sender = endpoint(app)
        scanner = endpoint("clamav")
        assert direction_allowed(rules, sender, scanner, "egress", 3310)
        assert direction_allowed(rules, scanner, sender, "ingress", 3310)
    prometheus = endpoint("prometheus")
    assert direction_allowed(rules, prometheus, backend, "egress", 8000)
    assert direction_allowed(rules, backend, prometheus, "ingress", 8000)
    dns = endpoint("coredns", "kube-system")
    assert direction_allowed(rules, backend, dns, "egress", 53, "UDP")
    assert not direction_allowed(rules, backend, dns, "egress", 443)
    assert not direction_allowed(rules, frontend, endpoint("public", "outside", "203.0.113.8"), "egress", 443)
    blackbox = endpoint("blackbox")
    assert direction_allowed(rules, prometheus, blackbox, "egress", 9115)
    assert direction_allowed(rules, blackbox, prometheus, "ingress", 9115)


def test_reviewed_database_and_private_ocr_rules_do_not_grant_frontend_or_unlisted_access():
    rules = policies(render('networkPolicy.runtimeEgress=[{"to":[{"ipBlock":{"cidr":"192.0.2.8/32"}}],'
                            '"ports":[{"protocol":"TCP","port":5432}]},'
                            '{"to":[{"podSelector":{"matchLabels":{"app":"private-ocr"}}}],'
                            '"ports":[{"protocol":"TCP","port":8080}]}]'))
    db = endpoint("managed-db", "outside", "192.0.2.8")
    backend = endpoint("studentkare-backend")
    assert direction_allowed(rules, backend, db, "egress", 5432)
    assert direction_allowed(rules, endpoint("studentkare-document-worker"), endpoint("private-ocr"), "egress", 8080)
    assert not direction_allowed(rules, endpoint("studentkare-frontend"), db, "egress", 5432)
    assert not direction_allowed(rules, backend, endpoint("other-db", "outside", "192.0.2.9"), "egress", 5432)
    assert not direction_allowed(rules, backend, db, "egress", 443)
    assert not direction_allowed(rules, backend, endpoint("private-ocr", "other-namespace"), "egress", 8080)


def test_maintenance_inventory_allows_only_configured_backup_and_signature_destinations():
    db = endpoint("managed-db", "outside", "192.0.2.8")
    signatures = endpoint("signatures", "outside", "192.0.2.10")
    rules = policies(render())
    assert not direction_allowed(rules, endpoint("studentkare-backup"), db, "egress", 5432)
    assert not direction_allowed(rules, endpoint("clamav"), signatures, "egress", 443)
    rules = policies(render('networkPolicy.maintenanceEgress=[{"to":[{"ipBlock":{"cidr":"192.0.2.8/32"}}],'
                            '"ports":[{"protocol":"TCP","port":5432}]},'
                            '{"to":[{"ipBlock":{"cidr":"192.0.2.10/32"}}],'
                            '"ports":[{"protocol":"TCP","port":443}]}]'))
    assert direction_allowed(rules, endpoint("studentkare-backup"), db, "egress", 5432)
    assert direction_allowed(rules, endpoint("clamav"), signatures, "egress", 443)
    assert not direction_allowed(rules, endpoint("studentkare-backup"), db, "egress", 443)
    assert not direction_allowed(rules, endpoint("clamav"), endpoint("unlisted", "outside", "192.0.2.11"), "egress", 443)
    assert not direction_allowed(rules, endpoint("studentkare-frontend"), signatures, "egress", 443)


def test_disabled_flag_omits_every_policy_and_empty_egress_rules_are_rejected():
    assert policies(render('networkPolicy.enabled=false')) == []
    with pytest.raises(subprocess.CalledProcessError):
        render('networkPolicy.runtimeEgress=[{"to":[],"ports":[{"port":443}]}]')


def test_api_and_worker_tmp_are_bounded_memory_on_a_read_only_root():
    deployments = {d["metadata"]["name"]: d for d in render() if d["kind"] == "Deployment"}
    for name in ("studentkare-backend", "studentkare-worker"):
        spec = deployments[name]["spec"]["template"]["spec"]
        container = spec["containers"][0]
        assert container["securityContext"]["readOnlyRootFilesystem"] is True
        assert {"name": "tmp", "mountPath": "/tmp"} in container["volumeMounts"]  # noqa: S108 — mount assertion only
        volume = next(v for v in spec["volumes"] if v["name"] == "tmp")
        assert volume["emptyDir"]["medium"] == "Memory"
        assert volume["emptyDir"]["sizeLimit"] == "256Mi"
