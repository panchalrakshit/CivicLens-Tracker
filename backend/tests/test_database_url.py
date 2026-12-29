"""DATABASE_URL normalisation: hosted Postgres URLs must gain the
psycopg driver; SQLite (local dev/tests) passes through unchanged."""
from app.config import normalise_database_url
from app.db import database_dialect


def test_postgres_scheme_gets_psycopg_driver():
    assert normalise_database_url(
        "postgres://user:pass@host:5432/db"
    ) == "postgresql+psycopg://user:pass@host:5432/db"


def test_postgresql_scheme_gets_psycopg_driver():
    assert normalise_database_url(
        "postgresql://user:pass@host/db?sslmode=require"
    ) == "postgresql+psycopg://user:pass@host/db?sslmode=require"


def test_sqlite_passes_through():
    assert normalise_database_url("sqlite:////tmp/x.db") == "sqlite:////tmp/x.db"


def test_empty_falls_back_to_local_sqlite():
    assert normalise_database_url("").startswith("sqlite:///")
    assert normalise_database_url(None).startswith("sqlite:///")


def test_health_dialect_label_is_safe():
    # Test suite runs on SQLite; label must never contain a URL.
    assert database_dialect() == "sqlite"
