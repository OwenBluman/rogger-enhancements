from app import db

EXPECTED_TABLES = {"athletes", "sessions", "activities", "streams", "recent_runs", "snapshots"}


def test_migrate_creates_tables_idempotently(conn):
    db.migrate(conn)  # second run (fixture already ran it once) must not fail
    with conn.cursor() as cur:
        cur.execute("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'")
        tables = {row["table_name"] for row in cur.fetchall()}
    assert EXPECTED_TABLES <= tables
