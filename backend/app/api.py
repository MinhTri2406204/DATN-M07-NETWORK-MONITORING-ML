from datetime import datetime, timedelta, timezone

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    status,
)
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import models, schemas
from app.ai_service import model_status, predict_metric
from app.auth import require_admin, require_collector, require_principal
from app.config import settings
from app.database import get_db
from app.telegram_service import (
    notify_ai_alert,
    notify_ai_recovery,
    send_test_notification,
    telegram_status,
)

router = APIRouter(prefix="/api/v1", dependencies=[Depends(require_principal)])

AI_ALERT_MESSAGES = {
    "icmp_attack": "AI phát hiện icmp flood",
    "syn_attack": "AI phát hiện syn flood",
    "udp_attack": "AI phát hiện udp flood"
}


def latest_ai_prediction(device_id: int, db: Session) -> models.AiPrediction | None:
    query = (
        select(models.AiPrediction)
        .where(models.AiPrediction.device_id == device_id)
        .order_by(
            models.AiPrediction.predicted_at.desc(),
            models.AiPrediction.id.desc(),
        )
        .limit(1)
    )
    return db.scalar(query)


def create_ai_alert_on_transition(
    device_id: int,
    prediction: dict[str, object],
    previous: models.AiPrediction | None,
) -> models.Alert | None:
    if prediction["status"] != "abnormal":
        return None

    scenario = str(prediction["top_scenario"])
    risk_score = float(prediction["risk_score"])
    level = "critical" if risk_score >= 90 else "warning"
    is_new_event = (
        previous is None
        or previous.status != "abnormal"
        or previous.top_scenario != scenario
    )
    is_critical_escalation = (
        previous is not None
        and previous.status == "abnormal"
        and previous.top_scenario == scenario
        and float(previous.risk_score) < 90
        and level == "critical"
    )
    if not is_new_event and not is_critical_escalation:
        return None

    confidence = float(prediction["top_scenario_confidence"])
    summary = AI_ALERT_MESSAGES.get(scenario, f"AI phát hiện kịch bản {scenario}")
    return models.Alert(
        device_id=device_id,
        level=level,
        source="ai",
        category=scenario,
        message=f"{summary}. Risk {risk_score:.1f}%, confidence {confidence:.1f}%.",
    )


def active_alert(
    db: Session,
    device_id: int,
    *,
    source: str,
    category: str | None = None,
    rule_id: int | None = None,
) -> models.Alert | None:
    query = select(models.Alert).where(
        models.Alert.device_id == device_id,
        models.Alert.source == source,
        models.Alert.status != "resolved",
    )
    if category is not None:
        query = query.where(models.Alert.category == category)
    if rule_id is not None:
        query = query.where(models.Alert.rule_id == rule_id)
    return db.scalar(query.order_by(models.Alert.created_at.desc()).limit(1))


def update_availability_alert(
    db: Session,
    device: models.Device,
    *,
    offline: bool,
    reason: str,
) -> models.Alert | None:
    current = active_alert(
        db,
        device.id,
        source="availability",
        category="offline",
    )
    if offline:
        if current is not None:
            return None
        alert = models.Alert(
            device_id=device.id,
            level="critical",
            source="availability",
            category="offline",
            message=f"Mất kết nối tới {device.name}: {reason}.",
        )
        db.add(alert)
        return alert
    if current is not None:
        current.status = "resolved"
    return None


def evaluate_alert_rules(
    db: Session,
    device: models.Device,
    metric: models.Metric,
) -> list[models.Alert]:
    created: list[models.Alert] = []
    rules = db.scalars(
        select(models.AlertRule)
        .where(models.AlertRule.enabled.is_(True))
        .order_by(models.AlertRule.id)
    )
    for rule in rules:
        value = getattr(metric, rule.metric_name, None)
        if value is None:
            continue
        level = None
        if value >= rule.critical_threshold:
            level = "critical"
        elif value >= rule.warning_threshold:
            level = "warning"
        current = active_alert(db, device.id, source="rule", rule_id=rule.id)
        if level is None:
            if current is not None:
                current.status = "resolved"
            continue
        if current is not None and current.level == level:
            continue
        if current is not None:
            current.status = "resolved"
        cooldown_cutoff = datetime.now(timezone.utc) - timedelta(seconds=rule.cooldown_seconds)
        recent = db.scalar(
            select(models.Alert.id)
            .where(
                models.Alert.device_id == device.id,
                models.Alert.rule_id == rule.id,
                models.Alert.level == level,
                models.Alert.created_at >= cooldown_cutoff,
            )
            .limit(1)
        )
        if recent is not None:
            continue
        alert = models.Alert(
            device_id=device.id,
            rule_id=rule.id,
            level=level,
            source="rule",
            category=rule.metric_name,
            message=(
                f"{rule.name}: {rule.metric_name} = {float(value):.2f}, "
                f"ngưỡng {level} = "
                f"{rule.critical_threshold if level == 'critical' else rule.warning_threshold:.2f}."
            ),
        )
        db.add(alert)
        created.append(alert)
    return created


def is_ai_recovery(
    prediction: dict[str, object],
    previous: models.AiPrediction | None,
) -> bool:
    return bool(
        prediction["status"] == "normal"
        and previous is not None
        and previous.status == "abnormal"
    )


def build_telegram_event(
    device: models.Device,
    metric: models.Metric,
    prediction: dict[str, object],
    *,
    level: str | None = None,
) -> dict[str, object]:
    return {
        "device_name": device.name,
        "ip_address": device.ip_address,
        "level": level,
        "risk_score": prediction["risk_score"],
        "top_scenario": prediction["top_scenario"],
        "top_scenario_confidence": prediction["top_scenario_confidence"],
        "cpu_percent": metric.cpu_percent,
        "memory_percent": metric.memory_percent,
        "traffic_in_mbps": metric.traffic_in_mbps,
        "traffic_out_mbps": metric.traffic_out_mbps,
        "latency_ms": metric.latency_ms,
        "packet_loss_percent": metric.packet_loss_percent,
        "collected_at": metric.collected_at,
    }


def mark_stale_devices_offline(db: Session) -> None:
    cutoff = datetime.now(timezone.utc) - timedelta(seconds=settings.device_stale_seconds)
    latest_metric_subquery = (
        select(
            models.Metric.device_id,
            func.max(models.Metric.collected_at).label("last_metric_at"),
        )
        .group_by(models.Metric.device_id)
        .subquery()
    )
    query = (
        select(models.Device)
        .join(latest_metric_subquery, latest_metric_subquery.c.device_id == models.Device.id)
        .where(
            models.Device.status == "online",
            latest_metric_subquery.c.last_metric_at < cutoff,
        )
    )
    stale_devices = list(db.scalars(query))
    if not stale_devices:
        return
    for device in stale_devices:
        device.status = "offline"
        update_availability_alert(
            db,
            device,
            offline=True,
            reason=f"không nhận metric trong hơn {settings.device_stale_seconds} giây",
        )
    db.commit()


@router.get(
    "/collector/devices",
    response_model=list[schemas.CollectorDeviceRead],
    tags=["Collector"],
)
def list_collector_devices(
    _collector=Depends(require_collector),
    db: Session = Depends(get_db),
) -> list[schemas.CollectorDeviceRead]:
    devices = db.scalars(
        select(models.Device)
        .where(models.Device.monitoring_enabled.is_(True))
        .order_by(models.Device.id)
    )
    return [
        schemas.CollectorDeviceRead(
            name=device.name,
            ip=device.ip_address,
            community=device.snmp_community,
            os_type=device.os_type,
            device_type=device.device_type,
            interface_name=device.interface_name or "",
        )
        for device in devices
    ]


@router.get("/devices", response_model=list[schemas.DeviceRead], tags=["Devices"])
def list_devices(db: Session = Depends(get_db)) -> list[models.Device]:
    mark_stale_devices_offline(db)
    return list(db.scalars(select(models.Device).order_by(models.Device.id)))


@router.post(
    "/devices", response_model=schemas.DeviceRead, status_code=status.HTTP_201_CREATED, tags=["Devices"]
)
def create_device(
    payload: schemas.DeviceCreate,
    _admin: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> models.Device:
    device = models.Device(**payload.model_dump())
    db.add(device)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="IP address already exists") from exc
    db.refresh(device)
    return device


def get_device_or_404(device_id: int, db: Session) -> models.Device:
    device = db.get(models.Device, device_id)
    if device is None:
        raise HTTPException(status_code=404, detail="Device not found")
    return device


def resolve_metric_device(payload: schemas.MetricCreate, db: Session) -> models.Device:
    if payload.device_id is not None:
        return get_device_or_404(payload.device_id, db)

    assert payload.ip_address is not None
    query = select(models.Device).where(models.Device.ip_address == payload.ip_address)
    device = db.scalar(query)
    if device is None:
        raise HTTPException(status_code=404, detail="Device not found")
    return device


@router.get("/devices/{device_id}", response_model=schemas.DeviceRead, tags=["Devices"])
def get_device(device_id: int, db: Session = Depends(get_db)) -> models.Device:
    mark_stale_devices_offline(db)
    return get_device_or_404(device_id, db)


@router.put("/devices/{device_id}", response_model=schemas.DeviceRead, tags=["Devices"])
def update_device(
    device_id: int,
    payload: schemas.DeviceUpdate,
    _admin: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> models.Device:
    device = get_device_or_404(device_id, db)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(device, field, value)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="IP address already exists") from exc
    db.refresh(device)
    return device


@router.delete("/devices/{device_id}", status_code=status.HTTP_204_NO_CONTENT, tags=["Devices"])
def delete_device(
    device_id: int,
    _admin: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> None:
    device = get_device_or_404(device_id, db)
    db.delete(device)
    db.commit()


@router.get(
    "/devices/{device_id}/metrics", response_model=list[schemas.MetricRead], tags=["Devices", "Metrics"]
)
def list_device_metrics(
    device_id: int,
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=1000),
    db: Session = Depends(get_db),
) -> list[models.Metric]:
    get_device_or_404(device_id, db)
    query = (
        select(models.Metric)
        .where(models.Metric.device_id == device_id)
        .order_by(models.Metric.collected_at.desc())
        .offset(skip)
        .limit(limit)
    )
    return list(db.scalars(query))


@router.get("/metrics", response_model=list[schemas.MetricRead], tags=["Metrics"])
def list_metrics(
    device_id: int | None = None,
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=1000),
    db: Session = Depends(get_db),
) -> list[models.Metric]:
    query = select(models.Metric)
    if device_id is not None:
        query = query.where(models.Metric.device_id == device_id)
    query = query.order_by(models.Metric.collected_at.desc()).offset(skip).limit(limit)
    return list(db.scalars(query))


def get_metric_or_404(metric_id: int, db: Session) -> models.Metric:
    metric = db.get(models.Metric, metric_id)
    if metric is None:
        raise HTTPException(status_code=404, detail="Metric not found")
    return metric


@router.get("/metrics/{metric_id}", response_model=schemas.MetricRead, tags=["Metrics"])
def get_metric(metric_id: int, db: Session = Depends(get_db)) -> models.Metric:
    return get_metric_or_404(metric_id, db)


@router.post(
    "/metrics", response_model=schemas.MetricRead, status_code=status.HTTP_201_CREATED, tags=["Metrics"]
)
def create_metric(
    payload: schemas.MetricCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
) -> models.Metric:
    device = resolve_metric_device(payload, db)
    previous_prediction = latest_ai_prediction(device.id, db)
    telegram_alert_event: dict[str, object] | None = None
    telegram_recovery_event: dict[str, object] | None = None
    metric = models.Metric(
        device_id=device.id,
        latency_ms=payload.latency_ms,
        packet_loss_percent=payload.packet_loss_percent,
        cpu_percent=payload.cpu_percent,
        memory_percent=payload.memory_percent,
        traffic_in_mbps=payload.traffic_in_mbps,
        traffic_out_mbps=payload.traffic_out_mbps,
        bandwidth_mbps=payload.bandwidth_mbps,
        uptime_seconds=payload.uptime_seconds,
        flow_duration=payload.Flow_Duration,
        flow_packets_s=payload.Flow_Packets_s,
        flow_bytes_s=payload.Flow_Bytes_s,
        flow_iat_mean=payload.Flow_IAT_Mean,
        flow_iat_std=payload.Flow_IAT_Std,
        fwd_bwd_ratio=payload.fwd_bwd_ratio,
        tcp_ratio=payload.tcp_ratio,
        udp_ratio=payload.udp_ratio,
        icmp_ratio=payload.icmp_ratio,
        syn_ratio=payload.syn_ratio,
        unique_dst_ports=payload.unique_dst_ports,
        label=payload.label,
        attack_type=payload.attack_type,
    )
    if payload.packet_loss_percent is not None:
        is_offline = payload.packet_loss_percent >= 100
        device.status = "offline" if is_offline else "online"
        update_availability_alert(
            db,
            device,
            offline=is_offline,
            reason="packet loss đạt 100%",
        )
    db.add(metric)
    db.flush()
    prediction_payload = predict_metric(payload)
    if prediction_payload is not None:
        db.add(
            models.AiPrediction(
                device_id=device.id,
                metric_id=metric.id,
                **prediction_payload,
            )
        )
        alert = create_ai_alert_on_transition(
            device.id,
            prediction_payload,
            previous_prediction,
        )
        if alert is not None:
            db.add(alert)
            db.flush()
            telegram_alert_event = build_telegram_event(
                device,
                metric,
                prediction_payload,
                level=alert.level,
            )
        elif is_ai_recovery(prediction_payload, previous_prediction):
            telegram_recovery_event = build_telegram_event(
                device,
                metric,
                prediction_payload,
            )
    evaluate_alert_rules(db, device, metric)
    db.commit()
    db.refresh(metric)
    if telegram_alert_event is not None:
        background_tasks.add_task(
            notify_ai_alert,
            telegram_alert_event,
        )
    if telegram_recovery_event is not None:
        background_tasks.add_task(
            notify_ai_recovery,
            telegram_recovery_event,
        )
    return metric


@router.delete("/metrics/{metric_id}", status_code=status.HTTP_204_NO_CONTENT, tags=["Metrics"])
def delete_metric(
    metric_id: int,
    _admin: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> None:
    metric = get_metric_or_404(metric_id, db)
    db.delete(metric)
    db.commit()


@router.get("/alerts", response_model=list[schemas.AlertRead], tags=["Alerts"])
def list_alerts(
    device_id: int | None = None,
    status_value: schemas.AlertStatus | None = Query(default=None, alias="status"),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=1000),
    db: Session = Depends(get_db),
) -> list[models.Alert]:
    query = select(models.Alert)
    if device_id is not None:
        query = query.where(models.Alert.device_id == device_id)
    if status_value is not None:
        query = query.where(models.Alert.status == status_value)
    query = query.order_by(models.Alert.created_at.desc()).offset(skip).limit(limit)
    return list(db.scalars(query))


def get_alert_or_404(alert_id: int, db: Session) -> models.Alert:
    alert = db.get(models.Alert, alert_id)
    if alert is None:
        raise HTTPException(status_code=404, detail="Alert not found")
    return alert


@router.get("/alerts/{alert_id}", response_model=schemas.AlertRead, tags=["Alerts"])
def get_alert(alert_id: int, db: Session = Depends(get_db)) -> models.Alert:
    return get_alert_or_404(alert_id, db)


@router.post(
    "/alerts", response_model=schemas.AlertRead, status_code=status.HTTP_201_CREATED, tags=["Alerts"]
)
def create_alert(
    payload: schemas.AlertCreate,
    _admin: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> models.Alert:
    get_device_or_404(payload.device_id, db)
    alert = models.Alert(**payload.model_dump(), source="manual", category="manual")
    db.add(alert)
    db.commit()
    db.refresh(alert)
    return alert


@router.patch("/alerts/{alert_id}", response_model=schemas.AlertRead, tags=["Alerts"])
def update_alert(
    alert_id: int,
    payload: schemas.AlertUpdate,
    _admin: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> models.Alert:
    alert = get_alert_or_404(alert_id, db)
    alert.status = payload.status
    db.commit()
    db.refresh(alert)
    return alert


@router.delete("/alerts/{alert_id}", status_code=status.HTTP_204_NO_CONTENT, tags=["Alerts"])
def delete_alert(
    alert_id: int,
    _admin: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> None:
    alert = get_alert_or_404(alert_id, db)
    db.delete(alert)
    db.commit()


def get_alert_rule_or_404(rule_id: int, db: Session) -> models.AlertRule:
    rule = db.get(models.AlertRule, rule_id)
    if rule is None:
        raise HTTPException(status_code=404, detail="Alert rule not found")
    return rule


@router.get(
    "/alert-rules",
    response_model=list[schemas.AlertRuleRead],
    tags=["Alert rules"],
)
def list_alert_rules(db: Session = Depends(get_db)) -> list[models.AlertRule]:
    return list(db.scalars(select(models.AlertRule).order_by(models.AlertRule.id)))


@router.post(
    "/alert-rules",
    response_model=schemas.AlertRuleRead,
    status_code=status.HTTP_201_CREATED,
    tags=["Alert rules"],
)
def create_alert_rule(
    payload: schemas.AlertRuleCreate,
    _admin: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> models.AlertRule:
    rule = models.AlertRule(**payload.model_dump())
    db.add(rule)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Alert rule name already exists") from exc
    db.refresh(rule)
    return rule


@router.put(
    "/alert-rules/{rule_id}",
    response_model=schemas.AlertRuleRead,
    tags=["Alert rules"],
)
def update_alert_rule(
    rule_id: int,
    payload: schemas.AlertRuleUpdate,
    _admin: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> models.AlertRule:
    rule = get_alert_rule_or_404(rule_id, db)
    changes = payload.model_dump(exclude_unset=True)
    warning = changes.get("warning_threshold", rule.warning_threshold)
    critical = changes.get("critical_threshold", rule.critical_threshold)
    if critical < warning:
        raise HTTPException(
            status_code=422,
            detail="Critical threshold must be greater than or equal to warning threshold",
        )
    for field, value in changes.items():
        setattr(rule, field, value)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Alert rule name already exists") from exc
    db.refresh(rule)
    return rule


@router.delete(
    "/alert-rules/{rule_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    tags=["Alert rules"],
)
def delete_alert_rule(
    rule_id: int,
    _admin: models.User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> None:
    rule = get_alert_rule_or_404(rule_id, db)
    db.delete(rule)
    db.commit()


@router.get("/ai/status", tags=["AI"])
def get_ai_status() -> dict[str, object]:
    return model_status()


@router.get("/notifications/telegram/status", tags=["Notifications"])
def get_telegram_status() -> dict[str, bool]:
    return telegram_status()


@router.post("/notifications/telegram/test", tags=["Notifications"])
def test_telegram_notification(
    _admin: models.User = Depends(require_admin),
) -> dict[str, str]:
    result = send_test_notification()
    if result.status in {"disabled", "not_configured"}:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=result.detail,
        )
    if not result.sent:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=result.detail,
        )
    return result.as_dict()


@router.get(
    "/ai-predictions",
    response_model=list[schemas.AiPredictionRead],
    tags=["AI"],
)
def list_ai_predictions(
    device_id: int | None = None,
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=1000),
    db: Session = Depends(get_db),
) -> list[models.AiPrediction]:
    query = select(models.AiPrediction)
    if device_id is not None:
        get_device_or_404(device_id, db)
        query = query.where(models.AiPrediction.device_id == device_id)
    query = (
        query.order_by(models.AiPrediction.predicted_at.desc())
        .offset(skip)
        .limit(limit)
    )
    return list(db.scalars(query))


@router.get("/dashboard/summary", response_model=schemas.DashboardSummary, tags=["Dashboard"])
def dashboard_summary(db: Session = Depends(get_db)) -> schemas.DashboardSummary:
    mark_stale_devices_offline(db)

    def device_count(status_value: str | None = None) -> int:
        query = select(func.count(models.Device.id))
        if status_value is not None:
            query = query.where(models.Device.status == status_value)
        return int(db.scalar(query) or 0)

    open_alerts = db.scalar(
        select(func.count(models.Alert.id)).where(models.Alert.status == "open")
    )
    critical_alerts = db.scalar(
        select(func.count(models.Alert.id)).where(
            models.Alert.status == "open", models.Alert.level == "critical"
        )
    )

    return schemas.DashboardSummary(
        total_devices=device_count(),
        online_devices=device_count("online"),
        offline_devices=device_count("offline"),
        unknown_devices=device_count("unknown"),
        total_metrics=int(db.scalar(select(func.count(models.Metric.id))) or 0),
        open_alerts=int(open_alerts or 0),
        critical_alerts=int(critical_alerts or 0),
        last_metric_at=db.scalar(select(func.max(models.Metric.collected_at))),
    )
