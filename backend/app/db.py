"""
Database connection pool and cursor management for VOC-ALL.
Uses psycopg2.pool.ThreadedConnectionPool for safe multithreaded connection pooling.
"""

from contextlib import contextmanager
import logging
import psycopg2
from psycopg2 import pool
from psycopg2.extras import RealDictCursor
from backend.app.config import settings

logger = logging.getLogger(__name__)

_pool: pool.ThreadedConnectionPool | None = None


def init_db_pool(raise_on_error: bool = False) -> bool:
    global _pool
    if _pool is not None:
        return True
    try:
        _pool = pool.ThreadedConnectionPool(
            minconn=settings.DB_MIN_CONN,
            maxconn=settings.DB_MAX_CONN,
            host=settings.DB_HOST,
            port=settings.DB_PORT,
            user=settings.DB_USER,
            password=settings.DB_PASSWORD,
            dbname=settings.DB_NAME,
            client_encoding="UTF8",
            cursor_factory=RealDictCursor,
        )
        logger.info("PostgreSQL connection pool initialized successfully.")
        return True
    except Exception as e:
        _pool = None
        logger.warning(f"Failed to connect to PostgreSQL database: {e}. Operating in fallback mode.")
        if raise_on_error:
            raise e
        return False


def is_db_connected() -> bool:
    """Checks whether the database connection is currently alive."""
    global _pool
    if _pool is None:
        return init_db_pool(raise_on_error=False)
    try:
        conn = _pool.getconn()
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT 1;")
            return True
        finally:
            _pool.putconn(conn)
    except Exception:
        return False


def close_db_pool():
    global _pool
    if _pool is not None:
        _pool.closeall()
        _pool = None
        logger.info("PostgreSQL connection pool closed.")


@contextmanager
def get_db():
    """
    Context manager that yields a psycopg2 database connection from the pool.
    Automatically handles commit/rollback and returns connection back to pool.
    """
    global _pool
    if _pool is None:
        if not init_db_pool(raise_on_error=False):
            raise ConnectionError("Database is currently unreachable")

    conn = _pool.getconn()
    try:
        yield conn
        conn.commit()
    except Exception as e:
        conn.rollback()
        logger.error(f"Database transaction error: {e}")
        raise e
    finally:
        _pool.putconn(conn)


@contextmanager
def get_cursor():
    """
    Convenience context manager that yields a RealDictCursor.
    """
    with get_db() as conn:
        cursor = conn.cursor()
        try:
            yield cursor
        finally:
            cursor.close()
