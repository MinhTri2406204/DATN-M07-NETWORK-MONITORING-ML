import { useId } from "react";
import EmptyState from "./EmptyState";
import { formatDateTime, formatMetric } from "../utils";
import { topologyEdgePath } from "../topologyGeometry";

const WIDTH = 760;
const HEIGHT = 390;
const CENTER = { x: WIDTH / 2, y: HEIGHT / 2 };
const HUB_RADIUS = 48;
const NODE_WIDTH = 148;
const NODE_HEIGHT = 64;

function finiteOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(0, numeric) : null;
}

function nodePosition(index, count) {
  const angle = -Math.PI / 2 + (2 * Math.PI * index) / Math.max(count, 1);
  return {
    x: CENTER.x + Math.cos(angle) * 265,
    y: CENTER.y + Math.sin(angle) * 145,
  };
}

function edgePath(node, offset = 0, reverse = false) {
  return topologyEdgePath(node, CENTER, HUB_RADIUS, NODE_WIDTH, NODE_HEIGHT, offset, reverse);
}

function FlowNode({ device, metric, position, maxRate, markerIn, markerOut }) {
  const inbound = finiteOrNull(metric?.traffic_in_mbps);
  const outbound = finiteOrNull(metric?.traffic_out_mbps);
  const hasDirection = inbound !== null || outbound !== null;
  const total = hasDirection
    ? (inbound || 0) + (outbound || 0)
    : finiteOrNull(metric?.bandwidth_mbps);
  const edgeWidth = (value) => 1.4 + (Math.min(value || 0, maxRate) / maxRate) * 2.4;
  const rateLabel = total === null ? "—" : formatMetric(total, "Mbps");
  const nodeClass = `flow-topology-node${device.status === "online" ? " is-online" : device.status === "offline" ? " is-offline" : ""}`;

  return (
    <g>
      {hasDirection ? (
        <>
          {outbound !== null && <path className={`flow-topology-edge flow-topology-edge--${outbound > 0 ? "out" : "idle"}`} d={edgePath(position, -4, true)} strokeWidth={outbound > 0 ? edgeWidth(outbound) : 1} markerEnd={outbound > 0 ? `url(#${markerOut})` : undefined}><title>{device.name}: ra {formatMetric(outbound, "Mbps")}</title></path>}
          {inbound !== null && <path className={`flow-topology-edge flow-topology-edge--${inbound > 0 ? "in" : "idle"}`} d={edgePath(position, 4)} strokeWidth={inbound > 0 ? edgeWidth(inbound) : 1} markerEnd={inbound > 0 ? `url(#${markerIn})` : undefined}><title>{device.name}: vào {formatMetric(inbound, "Mbps")}</title></path>}
        </>
      ) : total !== null ? (
        <path className={`flow-topology-edge flow-topology-edge--${total > 0 ? "total" : "idle"}`} d={edgePath(position)} strokeWidth={total > 0 ? edgeWidth(total) : 1}><title>{device.name}: tổng {formatMetric(total, "Mbps")}</title></path>
      ) : (
        <path className="flow-topology-edge flow-topology-edge--empty" d={edgePath(position)}><title>{device.name}: chưa có dữ liệu lưu lượng</title></path>
      )}
      <g className={nodeClass} transform={`translate(${position.x - NODE_WIDTH / 2} ${position.y - NODE_HEIGHT / 2})`}>
        <title>{device.name} — {device.ip_address} — {rateLabel}</title>
        <rect width={NODE_WIDTH} height={NODE_HEIGHT} rx="9" />
        <circle cx="14" cy="16" r="4" />
        <foreignObject x="25" y="7" width={NODE_WIDTH - 35} height="18"><div className="flow-topology-node__name" title={device.name}>{device.name}</div></foreignObject>
        <foreignObject x="12" y="27" width={NODE_WIDTH - 24} height="15"><div className="flow-topology-node__ip" title={device.ip_address}>{device.ip_address}</div></foreignObject>
        <foreignObject x="12" y="45" width={NODE_WIDTH - 24} height="15"><div className="flow-topology-node__rate" title={rateLabel}>{rateLabel}</div></foreignObject>
      </g>
    </g>
  );
}

export default function FlowTopology({ devices = [], metrics = [] }) {
  const instanceId = useId();
  const markerIn = `flow-arrow-in-${instanceId}`;
  const markerOut = `flow-arrow-out-${instanceId}`;
  const latestByDevice = new Map();
  for (const metric of metrics) {
    const current = latestByDevice.get(metric.device_id);
    if (!current || new Date(metric.collected_at) > new Date(current.collected_at)) {
      latestByDevice.set(metric.device_id, metric);
    }
  }

  if (!devices.length) {
    return <section className="panel"><EmptyState title="Chưa có thiết bị để vẽ flow" description="Thêm thiết bị trong trang Thiết bị để bắt đầu giám sát." /></section>;
  }

  const visibleDevices = devices.slice(0, 10);
  const visibleMetrics = visibleDevices.map((device) => latestByDevice.get(device.id));
  const rates = visibleMetrics.flatMap((metric) => {
    if (!metric) return [];
    const inRate = finiteOrNull(metric.traffic_in_mbps);
    const outRate = finiteOrNull(metric.traffic_out_mbps);
    const values = [inRate, outRate].filter((value) => value !== null);
    if (!values.length) values.push(finiteOrNull(metric.bandwidth_mbps));
    return values.filter((value) => value !== null);
  });
  const maxRate = Math.max(1, ...rates);
  const newest = metrics.reduce((latest, metric) => (
    !latest || new Date(metric.collected_at) > new Date(latest) ? metric.collected_at : latest
  ), null);
  const reportedCount = visibleDevices.filter((device) => latestByDevice.has(device.id)).length;

  return (
    <section className="panel flow-topology-panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">NetFlow · traffic theo thiết bị</p>
          <h2>Sơ đồ luồng mạng</h2>
          <p>Mũi tên và độ dày đường biểu thị tốc độ vào/ra gần nhất từ backend.</p>
        </div>
        <div className="flow-topology-meta">
          <strong>{reportedCount}/{visibleDevices.length}</strong>
          <span>thiết bị có metric</span>
        </div>
      </div>

      <div className="flow-topology-canvas" role="img" aria-label="Sơ đồ traffic vào và ra giữa mạng với các thiết bị được giám sát">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="xMidYMid meet">
          <defs>
            <marker id={markerIn} viewBox="0 0 10 10" refX="10" refY="5" markerWidth="3.5" markerHeight="3.5" markerUnits="strokeWidth" orient="auto"><path fill="var(--chart-blue)" d="M 0 0 L 10 5 L 0 10 z" /></marker>
            <marker id={markerOut} viewBox="0 0 10 10" refX="10" refY="5" markerWidth="3.5" markerHeight="3.5" markerUnits="strokeWidth" orient="auto"><path fill="var(--chart-green)" d="M 0 0 L 10 5 L 0 10 z" /></marker>
          </defs>
          {visibleDevices.map((device, index) => (
            <FlowNode
              key={device.id}
              device={device}
              metric={latestByDevice.get(device.id)}
              position={nodePosition(index, visibleDevices.length)}
              maxRate={maxRate}
              markerIn={markerIn}
              markerOut={markerOut}
            />
          ))}
          <g className="flow-topology-hub" transform={`translate(${CENTER.x} ${CENTER.y})`}>
            <circle r={HUB_RADIUS} />
            <path d="M -17 -4 H 17 M -12 5 H 12 M -7 14 H 7" />
            <text y="70">MẠNG</text>
          </g>
        </svg>
      </div>

      <div className="flow-topology-footer">
        <div className="flow-topology-legend">
          <span><i className="flow-legend-dot flow-legend-dot--in" />Vào thiết bị</span>
          <span><i className="flow-legend-dot flow-legend-dot--out" />Ra khỏi thiết bị</span>
          <span><i className="flow-legend-line" />Bề dày theo Mbps</span>
        </div>
        <span>Cập nhật: {formatDateTime(newest)}</span>
      </div>
      {devices.length > visibleDevices.length && <p className="flow-topology-note">Đang hiển thị 10/{devices.length} thiết bị đầu tiên.</p>}
      <p className="flow-topology-note">Backend hiện cung cấp metric tổng hợp theo thiết bị, chưa có bản ghi từng cặp IP nguồn–đích.</p>
    </section>
  );
}
