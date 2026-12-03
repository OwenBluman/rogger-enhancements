import os

import pytest

from app import db

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL", "postgresql:///rogger_test")


@pytest.fixture
def conn():
    """A connection to an empty, freshly migrated test database."""
    c = db.connect(TEST_DATABASE_URL)
    with c.cursor() as cur:
        cur.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public;")
    c.commit()
    db.migrate(c)
    yield c
    c.rollback()
    c.close()
