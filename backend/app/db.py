"""PostgreSQL access: connections and numbered .sql migrations (plain SQL, no ORM)."""

import sys
from pathlib import Path

import psycopg
from psycopg.rows import dict_row

MIGRATIONS_DIR = Path(__file__).resolve().parent.parent / "migrations"


def connect(url: str) -> psycopg.Connection:
    # prepare_threshold=None: no server-side prepared statements, which Neon's pooled
    # (PgBouncer transaction-mode) connection string doesn't support.
    return psycopg.connect(url, row_factory=dict_row, autocommit=False, prepare_threshold=None)


def migrate(conn: psycopg.Connection) -> None:
    """Apply migrations/*.sql in filename order, each exactly once."""
    with conn.cursor() as cur:
        cur.execute("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY)")
        cur.execute("SELECT name FROM schema_migrations")
        applied = {row["name"] for row in cur.fetchall()}
        for path in sorted(MIGRATIONS_DIR.glob("*.sql")):
            if path.name in applied:
                continue
            cur.execute(path.read_text())
            cur.execute("INSERT INTO schema_migrations (name) VALUES (%s)", (path.name,))
    conn.commit()


def get_conn():
    """FastAPI dependency: one connection per request, committed on success."""
    from app.config import get_settings

    conn = connect(get_settings().database_url)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    # Usage: DATABASE_URL=... python -m app.db migrate
    if sys.argv[1:] == ["migrate"]:
        from app.config import get_settings

        with connect(get_settings().database_url) as c:
            migrate(c)
        print("migrations applied")
