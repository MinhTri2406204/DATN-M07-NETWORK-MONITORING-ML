from collections.abc import Generator

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import settings


class Base(DeclarativeBase):
    pass


connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}
engine = create_engine(settings.database_url, connect_args=connect_args, pool_pre_ping=True)

if settings.database_url.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def enable_sqlite_foreign_keys(dbapi_connection, _connection_record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def ensure_schema_compatibility() -> None:
    """Apply additive columns without destroying an existing SQLite/PostgreSQL DB."""
    inspector = inspect(engine)
    statements = []
    tables = set(inspector.get_table_names())

    def add_missing(table: str, columns: dict[str, str]) -> None:
        if table not in tables:
            return
        existing = {column["name"] for column in inspector.get_columns(table)}
        for name, sql_type in columns.items():
            if name not in existing:
                statements.append(f"ALTER TABLE {table} ADD COLUMN {name} {sql_type}")

    add_missing(
        "devices",
        {
            "device_type": "VARCHAR(50) DEFAULT 'router'",
            "description": "TEXT",
            "os_type": "VARCHAR(20) DEFAULT 'mikrotik'",
            "snmp_community": "VARCHAR(100) DEFAULT 'public'",
            "interface_name": "VARCHAR(100)",
            "monitoring_enabled": "BOOLEAN DEFAULT TRUE",
        },
    )
    add_missing(
        "metrics",
        {
            "traffic_in_mbps": "FLOAT",
            "traffic_out_mbps": "FLOAT",
            "bandwidth_mbps": "FLOAT",
            "uptime_seconds": "INTEGER",
            "flow_duration": "FLOAT",
            "flow_packets_s": "FLOAT",
            "flow_bytes_s": "FLOAT",
            "flow_iat_mean": "FLOAT",
            "flow_iat_std": "FLOAT",
            "fwd_bwd_ratio": "FLOAT",
            "tcp_ratio": "FLOAT",
            "udp_ratio": "FLOAT",
            "icmp_ratio": "FLOAT",
            "syn_ratio": "FLOAT",
            "unique_dst_ports": "INTEGER",
            "label": "VARCHAR(30)",
            "attack_type": "VARCHAR(30)",
        },
    )
    add_missing(
        "alerts",
        {
            "rule_id": "INTEGER",
            "source": "VARCHAR(30) DEFAULT 'manual'",
            "category": "VARCHAR(50)",
        },
    )

    if not statements and not ({"devices", "alerts"} & tables):
        return

    with engine.begin() as connection:
        for statement in statements:
            connection.execute(text(statement))
        if "devices" in tables:
            connection.execute(text("UPDATE devices SET device_type='router' WHERE device_type IS NULL"))
            connection.execute(text("UPDATE devices SET os_type='mikrotik' WHERE os_type IS NULL"))
            connection.execute(text("UPDATE devices SET snmp_community='public' WHERE snmp_community IS NULL"))
            connection.execute(text("UPDATE devices SET monitoring_enabled=TRUE WHERE monitoring_enabled IS NULL"))
        if "alerts" in tables:
            connection.execute(text("UPDATE alerts SET source='manual' WHERE source IS NULL"))


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
