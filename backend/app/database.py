"""SQLAlchemy 2.0 engine, session management, and explicit transaction lifecycle."""

from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
import random
import threading
import time
from typing import Any

from sqlalchemy import Connection, Engine, create_engine, event, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, sessionmaker

from app.config import get_settings

DEFAULT_SQLITE_BUSY_TIMEOUT_MS = 5000
_sqlite_immediate_tx: ContextVar[bool] = ContextVar("_sqlite_immediate_tx", default=False)


class DatabaseLockError(RuntimeError):
    """Raised when SQLite write-lock acquisition exhausts its retry budget."""


def _is_sqlite(database_url: str) -> bool:
    return database_url.startswith("sqlite")


def _is_sqlite_lock_error(exc: OperationalError) -> bool:
    message = f"{exc} {getattr(exc, 'orig', '')}".lower()
    return "database is locked" in message or "database table is locked" in message


def is_sqlite_immediate_tx_active() -> bool:
    """Return whether the current execution context requests SQLite BEGIN IMMEDIATE."""
    return _sqlite_immediate_tx.get()


def create_db_engine(
    database_url: str,
    *,
    echo: bool = False,
    sqlite_busy_timeout_ms: int = DEFAULT_SQLITE_BUSY_TIMEOUT_MS,
) -> Engine:
    """Create a configured SQLAlchemy Engine for SQLite or PostgreSQL."""
    engine_kwargs: dict[str, Any] = {
        "echo": echo,
        "future": True,
    }

    if _is_sqlite(database_url):
        engine_kwargs["connect_args"] = {"check_same_thread": False}
    else:
        engine_kwargs["pool_pre_ping"] = True

    db_engine = create_engine(database_url, **engine_kwargs)

    if _is_sqlite(database_url):
        is_memory = ":memory:" in database_url

        @event.listens_for(db_engine, "connect")
        def _set_sqlite_pragmas(dbapi_connection: Any, _connection_record: Any) -> None:
            # Let SQLAlchemy own explicit BEGIN / BEGIN IMMEDIATE / COMMIT / ROLLBACK.
            dbapi_connection.isolation_level = None
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            if not is_memory:
                cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute(f"PRAGMA busy_timeout={int(sqlite_busy_timeout_ms)}")
            cursor.close()

        @event.listens_for(db_engine, "begin")
        def _on_sqlite_begin(conn: Connection) -> None:
            if _sqlite_immediate_tx.get():
                conn.exec_driver_sql("BEGIN IMMEDIATE")
            else:
                conn.exec_driver_sql("BEGIN")

    return db_engine


_settings = get_settings()
engine: Engine = create_db_engine(_settings.database_url, echo=_settings.sql_echo)
SessionLocal = sessionmaker(
    bind=engine,
    autocommit=False,
    autoflush=False,
    expire_on_commit=False,
    class_=Session,
)

_DEFAULT_ENGINE_LOCK = threading.Lock()
_DEFAULT_ENGINE_LEASES: int = 0


def get_default_engine_lease_count() -> int:
    """Return the current number of active lifecycle leases on the default engine."""
    with _DEFAULT_ENGINE_LOCK:
        return _DEFAULT_ENGINE_LEASES


def acquire_default_engine_lease() -> Engine:
    """Acquire a reference-counted lifecycle lease on the default module-level engine."""
    global _DEFAULT_ENGINE_LEASES
    with _DEFAULT_ENGINE_LOCK:
        _DEFAULT_ENGINE_LEASES += 1
        return engine


def release_default_engine_lease() -> bool:
    """Release one lifecycle lease; dispose the default engine atomically when leases reach zero."""
    global _DEFAULT_ENGINE_LEASES
    with _DEFAULT_ENGINE_LOCK:
        if _DEFAULT_ENGINE_LEASES <= 0:
            return False
        _DEFAULT_ENGINE_LEASES -= 1
        if _DEFAULT_ENGINE_LEASES == 0:
            engine.dispose()
            return True
        return False


@contextmanager
def read_transaction(session_factory: sessionmaker[Session]) -> Iterator[Session]:
    """Open a short read-only transaction and close it cleanly on exit."""
    with session_factory() as session:
        with session.begin():
            yield session


@contextmanager
def write_transaction(
    session_factory: sessionmaker[Session],
    *,
    max_lock_retries: int = 3,
    retry_base_delay_seconds: float = 0.025,
    retry_jitter_seconds: float = 0.015,
) -> Iterator[Session]:
    """Open an atomic write transaction using BEGIN IMMEDIATE (SQLite) or READ COMMITTED (PostgreSQL).

    Retries occur strictly if initial SQLite write-lock acquisition fails prior
    to entering the caller's transaction body. Any failure after the lock has
    been acquired rolls back via ``session.begin()`` and propagates immediately
    without replay.
    """
    bind = session_factory.kw.get("bind")
    is_sqlite = bind is not None and bind.dialect.name == "sqlite"

    if not is_sqlite:
        with session_factory() as session:
            with session.begin():
                session.connection()
                yield session
        return

    attempt_num = 0
    while True:
        lock_acquired = False
        token = _sqlite_immediate_tx.set(True)
        try:
            with session_factory() as session:
                try:
                    with session.begin():
                        conn = session.connection()
                        if not conn.in_transaction():
                            raise RuntimeError("Expected active SQLite transaction after connection().")
                        _sqlite_immediate_tx.reset(token)
                        token = None
                        lock_acquired = True
                        yield session
                    return
                except OperationalError as exc:
                    if not lock_acquired and _is_sqlite_lock_error(exc):
                        if attempt_num < max_lock_retries:
                            attempt_num += 1
                            delay = retry_base_delay_seconds * (2 ** (attempt_num - 1))
                            if retry_jitter_seconds > 0:
                                delay += random.uniform(0.0, retry_jitter_seconds)
                            time.sleep(delay)
                            continue
                        raise DatabaseLockError(
                            "SQLite write lock acquisition failed after exhausting retry budget."
                        ) from exc
                    raise
        finally:
            if token is not None:
                _sqlite_immediate_tx.reset(token)


def check_database_connection(db: Session) -> bool:
    """Execute a lightweight query to verify database connectivity."""
    db.execute(text("SELECT 1"))
    return True
