"""Local incident audit records, isolated by the server's memory bank."""

from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import (
    JSON, Boolean, Column, DateTime, Index, Integer, MetaData, String, Table,
    URL, create_engine, delete, select, update,
)
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.orm import sessionmaker


class Conflict(Exception):
    """Another request created, changed or removed this incident."""


_metadata = MetaData()
_records = Table(
    "incidents", _metadata,
    Column("bank", String, primary_key=True),
    Column("id", String, primary_key=True),
    Column("created_utc", DateTime, nullable=False),
    Column("verified", Boolean, nullable=False),
    Column("version", Integer, nullable=False),
    Column("payload", JSON, nullable=False),
    Index("ix_incidents_bank_created", "bank", "created_utc"),
)
_c = _records.c


class Store:
    def __init__(self, path: Path, bank: str):
        if not bank.strip():
            raise ValueError("A memory bank is required")
        path.parent.mkdir(parents=True, exist_ok=True)
        self._engine = create_engine(URL.create("sqlite", database=str(path)))
        _metadata.create_all(self._engine)
        self._sessions = sessionmaker(self._engine)
        self._scope = _c.bank == bank
        self._bank = bank

    def save(self, record: dict) -> dict:
        """Insert once or atomically replace the version the caller read."""
        payload = record.copy()
        old = payload.pop("version", 0)
        if "version" in record and (type(old) is not int or old < 1):
            raise Conflict("Invalid incident version")
        if type(payload["verified"]) is not bool:
            raise ValueError("Verification must be boolean")
        created = datetime.fromisoformat(payload["created"])
        if created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        values = dict(
            created_utc=created.astimezone(timezone.utc).replace(tzinfo=None),
            verified=payload["verified"],
            version=old + 1,
            payload=payload,
        )
        if old:
            statement = update(_records).where(
                self._scope, _c.id == payload["id"], _c.version == old
            ).values(**values)
        else:
            statement = insert(_records).values(
                bank=self._bank, id=payload["id"], **values
            ).on_conflict_do_nothing(index_elements=[_c.bank, _c.id])
        with self._sessions.begin() as session:
            if session.execute(statement).rowcount != 1:
                raise Conflict("Incident changed, reload before saving")
        return {**payload, "version": old + 1}

    def _read(self, *filters) -> list[dict]:
        statement = select(_c.payload, _c.version).where(
            self._scope, *filters
        ).order_by(_c.created_utc.desc(), _c.id.desc())
        with self._sessions() as session:
            return [
                {**payload, "version": version}
                for payload, version in session.execute(statement)
            ]

    def get(self, id: str) -> dict:
        found = self._read(_c.id == id)
        if not found:
            raise KeyError(id)
        return found[0]

    def all(self) -> list[dict]:
        return self._read()

    def verified(self) -> list[dict]:
        return self._read(_c.verified.is_(True))

    def clear(self) -> int:
        with self._sessions.begin() as session:
            return session.execute(delete(_records).where(self._scope)).rowcount

    def dispose(self) -> None:
        self._engine.dispose()
