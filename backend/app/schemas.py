import json
from datetime import datetime
from ipaddress import ip_address
from typing import Literal

from pydantic import AliasChoices, BaseModel, ConfigDict, Field, field_validator, model_validator

DeviceStatus = Literal["online", "offline", "unknown"]
AlertLevel = Literal["info", "warning", "critical"]
AlertStatus = Literal["open", "acknowledged", "resolved"]
UserRole = Literal["admin", "viewer"]
DeviceType = Literal["router", "switch", "firewall", "server", "other"]
OsType = Literal["mikrotik", "asa", "ios"]
RuleMetric = Literal[
    "cpu_percent",
    "memory_percent",
    "traffic_in_mbps",
    "traffic_out_mbps",
    "bandwidth_mbps",
    "latency_ms",
    "packet_loss_percent",
]


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class DeviceCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    ip_address: str = Field(min_length=3, max_length=45)
    device_type: DeviceType = "router"
    location: str | None = Field(default=None, max_length=150)
    description: str | None = Field(default=None, max_length=1000)
    os_type: OsType = "mikrotik"
    snmp_community: str = Field(default="public", min_length=1, max_length=100)
    interface_name: str | None = Field(default=None, max_length=100)
    monitoring_enabled: bool = True
    status: DeviceStatus = "unknown"

    @field_validator("ip_address")
    @classmethod
    def validate_ip_address(cls, value: str) -> str:
        try:
            return str(ip_address(value))
        except ValueError as exc:
            raise ValueError("Invalid IPv4 or IPv6 address") from exc


class DeviceUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    ip_address: str | None = Field(default=None, min_length=3, max_length=45)
    device_type: DeviceType | None = None
    location: str | None = Field(default=None, max_length=150)
    description: str | None = Field(default=None, max_length=1000)
    os_type: OsType | None = None
    snmp_community: str | None = Field(default=None, min_length=1, max_length=100)
    interface_name: str | None = Field(default=None, max_length=100)
    monitoring_enabled: bool | None = None
    status: DeviceStatus | None = None

    @field_validator("ip_address")
    @classmethod
    def validate_ip_address(cls, value: str | None) -> str | None:
        if value is None:
            return value
        try:
            return str(ip_address(value))
        except ValueError as exc:
            raise ValueError("Invalid IPv4 or IPv6 address") from exc


class DeviceRead(ORMModel):
    id: int
    name: str
    ip_address: str
    device_type: str
    location: str | None
    description: str | None
    os_type: str
    interface_name: str | None
    monitoring_enabled: bool
    status: str
    created_at: datetime
    updated_at: datetime


class MetricCreate(BaseModel):
    device_id: int | None = Field(default=None, ge=1)
    ip_address: str | None = Field(default=None, min_length=3, max_length=45)
    latency_ms: float | None = Field(default=None, ge=0)
    packet_loss_percent: float | None = Field(default=None, ge=0, le=100)
    cpu_percent: float | None = Field(default=None, ge=0, le=100)
    memory_percent: float | None = Field(default=None, ge=0, le=100)
    traffic_in_mbps: float | None = Field(default=None, ge=0)
    traffic_out_mbps: float | None = Field(default=None, ge=0)
    bandwidth_mbps: float | None = Field(default=None, ge=0)
    uptime_seconds: int | None = Field(default=None, ge=0)
    Flow_Duration: float | None = Field(default=None, ge=0)
    Flow_Packets_s: float | None = Field(default=None, ge=0)
    Flow_Bytes_s: float | None = Field(default=None, ge=0)
    Flow_IAT_Mean: float | None = Field(default=None, ge=0)
    Flow_IAT_Std: float | None = Field(default=None, ge=0)
    fwd_bwd_ratio: float | None = Field(
        default=None,
        ge=0,
        validation_alias=AliasChoices("Fwd/Bwd_Ratio", "fwd_bwd_ratio"),
    )
    tcp_ratio: float | None = Field(default=None, ge=0, le=1)
    udp_ratio: float | None = Field(default=None, ge=0, le=1)
    icmp_ratio: float | None = Field(default=None, ge=0, le=1)
    syn_ratio: float | None = Field(default=None, ge=0, le=1)
    unique_dst_ports: int | None = Field(default=None, ge=0)
    label: str | None = Field(default=None, max_length=30)
    attack_type: str | None = Field(default=None, max_length=30)

    @field_validator("ip_address")
    @classmethod
    def validate_metric_ip_address(cls, value: str | None) -> str | None:
        if value is None:
            return value
        try:
            return str(ip_address(value))
        except ValueError as exc:
            raise ValueError("Invalid IPv4 or IPv6 address") from exc

    @model_validator(mode="after")
    def require_at_least_one_measurement(self) -> "MetricCreate":
        if self.device_id is None and self.ip_address is None:
            raise ValueError("Either device_id or ip_address is required")
        if self.device_id is not None and self.ip_address is not None:
            raise ValueError("Provide only one of device_id or ip_address")

        measurements = (
            self.latency_ms,
            self.packet_loss_percent,
            self.cpu_percent,
            self.memory_percent,
            self.traffic_in_mbps,
            self.traffic_out_mbps,
            self.bandwidth_mbps,
            self.uptime_seconds,
            self.Flow_Duration,
            self.Flow_Packets_s,
            self.Flow_Bytes_s,
            self.Flow_IAT_Mean,
            self.Flow_IAT_Std,
            self.fwd_bwd_ratio,
            self.tcp_ratio,
            self.udp_ratio,
            self.icmp_ratio,
            self.syn_ratio,
            self.unique_dst_ports,
        )
        if all(value is None for value in measurements):
            raise ValueError("At least one metric value is required")
        return self


class MetricRead(ORMModel):
    id: int
    device_id: int
    latency_ms: float | None
    packet_loss_percent: float | None
    cpu_percent: float | None
    memory_percent: float | None
    traffic_in_mbps: float | None
    traffic_out_mbps: float | None
    bandwidth_mbps: float | None
    uptime_seconds: int | None
    flow_duration: float | None
    flow_packets_s: float | None
    flow_bytes_s: float | None
    flow_iat_mean: float | None
    flow_iat_std: float | None
    fwd_bwd_ratio: float | None
    tcp_ratio: float | None
    udp_ratio: float | None
    icmp_ratio: float | None
    syn_ratio: float | None
    unique_dst_ports: int | None
    label: str | None
    attack_type: str | None
    collected_at: datetime


class AlertCreate(BaseModel):
    device_id: int
    level: AlertLevel = "warning"
    message: str = Field(min_length=1, max_length=1000)


class AlertUpdate(BaseModel):
    status: AlertStatus


class AlertRead(ORMModel):
    id: int
    device_id: int
    rule_id: int | None
    level: str
    source: str
    category: str | None
    message: str
    status: str
    created_at: datetime


class AiPredictionRead(ORMModel):
    id: int
    device_id: int
    metric_id: int
    status: str
    risk_score: float
    top_scenario: str
    top_scenario_confidence: float
    scenario_probabilities: dict[str, float]
    predicted_at: datetime

    @field_validator("scenario_probabilities", mode="before")
    @classmethod
    def parse_legacy_scenario_probabilities(cls, value: object) -> object:
        # Older rows may contain a JSON-encoded string instead of a JSON object.
        if isinstance(value, str):
            try:
                return json.loads(value)
            except json.JSONDecodeError:
                return value
        return value


class DashboardSummary(BaseModel):
    total_devices: int
    online_devices: int
    offline_devices: int
    unknown_devices: int
    total_metrics: int
    open_alerts: int
    critical_alerts: int
    last_metric_at: datetime | None


class AuthStatus(BaseModel):
    setup_required: bool


class LoginRequest(BaseModel):
    username: str = Field(min_length=3, max_length=80)
    password: str = Field(min_length=8, max_length=128)


class BootstrapRequest(LoginRequest):
    pass


class UserCreate(LoginRequest):
    role: UserRole = "viewer"
    is_active: bool = True


class UserUpdate(BaseModel):
    password: str | None = Field(default=None, min_length=8, max_length=128)
    role: UserRole | None = None
    is_active: bool | None = None


class UserRead(ORMModel):
    id: int
    username: str
    role: str
    is_active: bool
    created_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_at: datetime
    user: UserRead


class AlertRuleCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    metric_name: RuleMetric
    warning_threshold: float = Field(ge=0)
    critical_threshold: float = Field(ge=0)
    enabled: bool = True
    cooldown_seconds: int = Field(default=300, ge=0, le=86_400)

    @model_validator(mode="after")
    def validate_thresholds(self) -> "AlertRuleCreate":
        if self.critical_threshold < self.warning_threshold:
            raise ValueError("Critical threshold must be greater than or equal to warning threshold")
        return self


class AlertRuleUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    metric_name: RuleMetric | None = None
    warning_threshold: float | None = Field(default=None, ge=0)
    critical_threshold: float | None = Field(default=None, ge=0)
    enabled: bool | None = None
    cooldown_seconds: int | None = Field(default=None, ge=0, le=86_400)


class AlertRuleRead(ORMModel):
    id: int
    name: str
    metric_name: str
    warning_threshold: float
    critical_threshold: float
    enabled: bool
    cooldown_seconds: int
    created_at: datetime
    updated_at: datetime


class CollectorDeviceRead(BaseModel):
    name: str
    ip: str
    community: str
    os_type: str
    device_type: str
    interface_name: str
