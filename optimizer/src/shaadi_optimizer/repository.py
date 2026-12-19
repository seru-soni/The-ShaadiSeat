from __future__ import annotations

from typing import Union

from .config import Settings
from .db import DynamoRepository
from .mongo_db import MongoRepository

Repository = Union[DynamoRepository, MongoRepository]

_mongo_singleton: MongoRepository | None = None
_mongo_uri_key: tuple[str, str] | None = None


def create_repository(settings: Settings) -> Repository:
    """Instantiate the configured persistent storage adapter (`dynamodb` or `mongodb`)."""
    global _mongo_singleton, _mongo_uri_key
    if settings.db_backend == "mongodb":
        key = (settings.mongodb_uri, settings.mongodb_db_name)
        if _mongo_singleton is None or _mongo_uri_key != key:
            _mongo_singleton = MongoRepository.from_settings(settings)
            _mongo_uri_key = key
        return _mongo_singleton
    return DynamoRepository.from_settings(settings)
