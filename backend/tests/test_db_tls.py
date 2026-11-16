"""Host and explicit query parameters determine TLS; credentials never do."""
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
PROBE = "import json; from services.db_sql import engine; print(json.dumps(dict(engine.url.query)))"


def sslmode(url, **extra):
    env = {key: value for key, value in os.environ.items() if key != "USE_PGBOUNCER"}
    env.update({"DATABASE_URL": url, "APP_ENV": "production", **extra})
    result = subprocess.run([sys.executable, "-c", PROBE], cwd=BACKEND, env=env,  # noqa: S603 — fixed probe
                            capture_output=True, text=True, check=True)
    return json.loads(result.stdout.splitlines()[-1])["sslmode"]


@pytest.mark.parametrize("url", [
    "postgresql://localhost:p@remote.example.test/db",
    "postgresql://u:localhost@remote.example.test/db",
    "postgresql://u:dokploy-postgres@remote.example.test/db",
    "postgresql://u:p@remote.example.test/127.0.0.1",
    "postgresql://u:p@remote.example.test/sslmode",
    "postgresql://u:p@localhost.remote.example.test/db",
    "postgresql://u:p@dokploy-postgres.remote.example.test/db",
])
def test_remote_hosts_require_tls_despite_misleading_other_url_parts(url):
    assert sslmode(url) == "require"


@pytest.mark.parametrize("host", ["localhost", "127.0.0.1", "[::1]", "dokploy-postgres"])
def test_intended_local_hosts_preserve_their_default(host):
    assert sslmode(f"postgresql://u:p@{host}/db") == "disable"


@pytest.mark.parametrize("mode", ["disable", "require", "verify-full"])
def test_explicit_mode_is_preserved(mode):
    assert sslmode(f"postgresql://u:p@remote.example.test/db?sslmode={mode}") == mode


def test_pgbouncer_and_testing_defaults_are_preserved():
    url = "postgresql://u:p@remote.example.test/db"
    assert sslmode(url, USE_PGBOUNCER="true") == "disable"
    assert sslmode(url, APP_ENV="testing") == "disable"
