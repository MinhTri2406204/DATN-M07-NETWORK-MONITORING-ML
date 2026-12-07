import MetricValue from "../components/MetricValue";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { aiApi, alertApi, deviceApi, metricApi, USE_MOCK_DATA } from "../api/api";
import EmptyState from "../components/EmptyState";
import DeviceAiPrediction from "../components/DeviceAiPrediction";
import ErrorBanner from "../components/ErrorBanner";
import LiveConnectionBadge from "../components/LiveConnectionBadge";
import LoadingState from "../components/LoadingState";
import MetricChart from "../components/MetricChart";
import PageHeader from "../components/PageHeader";
import StatusBadge from "../components/StatusBadge";
import useAutoRefresh, { getRefreshInterval } from "../hooks/useAutoRefresh";
import { activeAlerts, formatDateTime, formatRelativeTime, formatUptime, highestAlertLevel, isStale, newestMetric, sortMetricsAscending } from "../utils";

export default function DeviceDetailPage() {
  const { deviceId } = useParams();
  const numericId = Number(deviceId);
  const [device, setDevice] = useState(null);
  const [metrics, setMetrics] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [prediction, setPrediction] = useState(null);
  const [pointCount, setPointCount] = useState(30);
  const [notFound, setNotFound] = useState(!Number.isInteger(numericId) || numericId < 1);
  const intervalMs = getRefreshInterval();
  const polling = useAutoRefresh(async (signal) => {
    if (notFound) return;
    try {
      const [deviceData, metricData, alertData, predictionData] = await Promise.all([
        deviceApi.get(numericId, { signal }),
        metricApi.listByDevice({ deviceId: numericId, limit: 120, signal }),
        alertApi.list({ deviceId: numericId, limit: 100, signal }),
        aiApi.list({ deviceId: numericId, signal }),
      ]);
      setDevice(deviceData);
      setMetrics(metricData);
      setAlerts(alertData);
      const devicePredictions = predictionData
        .filter((item) => Number(item.device_id) === numericId)
        .sort((a, b) => new Date(b.predicted_at) - new Date(a.predicted_at));
      const newestMetricData = newestMetric(metricData);
      const matchingPrediction = USE_MOCK_DATA
        ? devicePredictions[0]
        : devicePredictions.find((item) => String(item.metric_id) === String(newestMetricData?.id));
      setPrediction(matchingPrediction || null);
    } catch (error) {
      if (error.status === 404) {
        setDevice(null);
        setMetrics([]);
        setAlerts([]);
        setPrediction(null);
        setNotFound(true);
        return;
      }
      throw error;
    }
  }, { intervalMs, enabled: !notFound });
  const chartData = useMemo(() => sortMetricsAscending(metrics).slice(-pointCount).map((metric) => ({
    ...metric,
    tcp_ratio: metric.tcp_ratio == null ? null : Number(metric.tcp_ratio) * 100,
    udp_ratio: metric.udp_ratio == null ? null : Number(metric.udp_ratio) * 100,
    icmp_ratio: metric.icmp_ratio == null ? null : Number(metric.icmp_ratio) * 100,
    syn_ratio: metric.syn_ratio == null ? null : Number(metric.syn_ratio) * 100,
  })), [metrics, pointCount]);
  const latest = useMemo(() => newestMetric(metrics), [metrics]);
  const currentAlerts = useMemo(() => activeAlerts(alerts).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)), [alerts]);
  const highestLevel = useMemo(() => highestAlertLevel(currentAlerts), [currentAlerts]);
  const liveStatus = polling.paused ? "paused" : polling.error ? "disconnected" : isStale(latest?.collected_at, intervalMs) ? "stale" : "live";

  if (notFound) return <div className="page page--center"><EmptyState title="Không tìm thấy thiết bị" description="Thiết bị có thể đã bị xóa hoặc đường dẫn không hợp lệ." action={<Link className="button button--primary" to="/devices">Quay lại danh sách</Link>} /></div>;
  if (polling.isInitialLoading && !device) return <div className="page"><LoadingState /></div>;
  return (
    <div className="page">
      <PageHeader eyebrow="Chi tiết thiết bị" title={device?.name || "Thiết bị"} description={device ? device.ip_address + (device.location ? " • " + device.location : "") : "Đang lấy thông tin thiết bị"} actions={<Link className="button button--secondary" to="/devices">← Danh sách thiết bị</Link>} />
      {device && <DeviceAiPrediction deviceName={device.name} prediction={prediction} />}
      <LiveConnectionBadge status={liveStatus} lastUpdated={polling.lastSuccessAt} intervalMs={intervalMs} onToggle={polling.togglePaused} onRefresh={polling.refresh} refreshing={polling.isRefreshing} />
      {polling.error && <ErrorBanner message={polling.error.message} onRetry={polling.refresh} />}
      {device && (
        <>
          <section className="device-overview panel">
            <div><span className="section-label">Trạng thái</span><StatusBadge status={device.status} /></div>
            <div><span className="section-label">Địa chỉ IP</span><strong className="mono">{device.ip_address}</strong></div>
            <div><span className="section-label">Vị trí</span><strong>{device.location || "—"}</strong></div>
            <div><span className="section-label">Loại thiết bị</span><strong>{device.device_type || "—"}</strong></div>
            <div><span className="section-label">Mô tả</span><strong>{device.description || "—"}</strong></div>
            <div><span className="section-label">Metric gần nhất</span><strong>{formatDateTime(latest?.collected_at)}</strong></div>
          </section>
          <section className={"device-health-summary panel" + (highestLevel ? " device-health-summary--" + highestLevel : "")}>
            <div>
              <span className="section-label">Sức khỏe hiện tại</span>
              <div className="device-health-title"><StatusBadge status={highestLevel || "online"} label={highestLevel ? undefined : "Ổn định"} /><strong>{currentAlerts.length ? `${currentAlerts.length} cảnh báo đang hoạt động` : "Không có sự cố cần xử lý"}</strong></div>
            </div>
            {currentAlerts.length ? (
              <div className="active-alert-preview">
                {currentAlerts.slice(0, 3).map((alert) => <div key={alert.id}><StatusBadge status={alert.level} /><span>{alert.message}</span><time>{formatRelativeTime(alert.created_at)}</time></div>)}
              </div>
            ) : <p>Không có cảnh báo đang hoạt động cho thiết bị này.</p>}
            <Link className="button button--secondary" to="/alerts">Mở trung tâm cảnh báo</Link>
          </section>
          <section className="kpi-grid kpi-grid--metrics device-metric-kpis">
            <article className="kpi-card"><span>Flow Duration</span><MetricValue value={latest?.flow_duration} unit="s" /></article>
            <article className="kpi-card"><span>Flow Packets/s</span><MetricValue value={latest?.flow_packets_s} unit="packets/s" /></article>
            <article className="kpi-card"><span>Flow Bytes/s</span><MetricValue value={latest?.flow_bytes_s} unit="bytes/s" /></article>
            <article className="kpi-card"><span>Traffic vào</span><MetricValue value={latest?.traffic_in_mbps} unit="Mbps" /></article>
            <article className="kpi-card"><span>Traffic ra</span><MetricValue value={latest?.traffic_out_mbps} unit="Mbps" /></article>
            <article className="kpi-card"><span>Bandwidth tổng</span><MetricValue value={latest?.bandwidth_mbps} unit="Mbps" /></article>
            <article className="kpi-card"><span>Latency gần nhất</span><MetricValue value={latest?.latency_ms} unit="ms" /></article>
            <article className="kpi-card"><span>Packet loss gần nhất</span><MetricValue value={latest?.packet_loss_percent} unit="%" /></article>
            <article className="kpi-card"><span>CPU gần nhất</span><MetricValue value={latest?.cpu_percent} unit="%" /></article>
            <article className="kpi-card"><span>RAM gần nhất</span><MetricValue value={latest?.memory_percent} unit="%" /></article>
            <article className="kpi-card"><span>Uptime thiết bị</span><strong>{formatUptime(latest?.uptime_seconds)}</strong></article>
            <article className="kpi-card"><span>Metric gần nhất</span><strong>{formatDateTime(latest?.collected_at)}</strong></article>
          </section>
          <div className="device-metric-section-heading">
            <h2>Phân bố giao thức · Collector</h2>
            <p>TCP, UDP và ICMP là tỷ trọng gói tin; SYN là tỷ lệ gói SYN trong TCP.</p>
          </div>
          <section className="kpi-grid device-protocol-kpis" aria-label="Tỷ lệ giao thức gần nhất">
            <article className="kpi-card"><span>TCP ratio</span><MetricValue value={latest?.tcp_ratio == null ? null : Number(latest.tcp_ratio) * 100} unit="%" /></article>
            <article className="kpi-card"><span>UDP ratio</span><MetricValue value={latest?.udp_ratio == null ? null : Number(latest.udp_ratio) * 100} unit="%" /></article>
            <article className="kpi-card"><span>ICMP ratio</span><MetricValue value={latest?.icmp_ratio == null ? null : Number(latest.icmp_ratio) * 100} unit="%" /></article>
            <article className="kpi-card"><span>SYN / TCP ratio</span><MetricValue value={latest?.syn_ratio == null ? null : Number(latest.syn_ratio) * 100} unit="%" /></article>
          </section>
          <div className="chart-toolbar">
            <div><span className="section-label">Khoảng dữ liệu</span><strong>{pointCount} mẫu gần nhất</strong></div>
            <div className="segmented-control" aria-label="Chọn số điểm biểu đồ">
              {[30, 60, 120].map((value) => <button className={pointCount === value ? "is-active" : ""} key={value} type="button" aria-pressed={pointCount === value} onClick={() => setPointCount(value)}>{value} mẫu</button>)}
            </div>
          </div>
          {!metrics.length ? <EmptyState title="Thiết bị chưa có metric" description="Biểu đồ sẽ được cập nhật khi Collector gửi dữ liệu." /> : (
            <div className="charts-grid">
              <MetricChart title="Flow Duration" description="Thời lượng của các luồng mạng" data={chartData} lines={[{ dataKey: "flow_duration", name: "Flow Duration", color: "var(--chart-blue)" }]} unit="" />
              <MetricChart title="Flow Packets/s" description="Số gói tin được ghi nhận mỗi giây" data={chartData} lines={[{ dataKey: "flow_packets_s", name: "Packets/s", color: "var(--chart-green)" }]} unit="packets/s" />
              <MetricChart title="Flow Bytes/s" description="Lưu lượng byte mỗi giây" data={chartData} lines={[{ dataKey: "flow_bytes_s", name: "Bytes/s", color: "var(--chart-orange)" }]} unit="bytes/s" />
              <MetricChart title="Traffic vào/ra" description="So sánh lưu lượng nhận và gửi" data={chartData} lines={[{ dataKey: "traffic_in_mbps", name: "Traffic vào", color: "var(--chart-blue)" }, { dataKey: "traffic_out_mbps", name: "Traffic ra", color: "var(--chart-green)" }]} unit="Mbps" />
              <MetricChart title="Latency" description="Độ trễ phản hồi của thiết bị" data={chartData} lines={[{ dataKey: "latency_ms", name: "Latency", color: "var(--chart-blue)" }]} unit="ms" />
              <MetricChart title="Packet loss" description="Tỷ lệ gói tin thất thoát" data={chartData} lines={[{ dataKey: "packet_loss_percent", name: "Packet loss", color: "var(--chart-orange)" }]} unit="%" domain={[0, 100]} />
              <MetricChart title="Phân bố gói tin TCP / UDP / ICMP và SYN trong TCP" description="Số liệu collector đo từ traffic; SYN là tập con của TCP" data={chartData} lines={[{ dataKey: "tcp_ratio", name: "TCP", color: "var(--chart-blue)" }, { dataKey: "udp_ratio", name: "UDP", color: "var(--chart-green)" }, { dataKey: "icmp_ratio", name: "ICMP", color: "var(--chart-orange)" }, { dataKey: "syn_ratio", name: "SYN", color: "var(--chart-purple)" }]} unit="%" domain={[0, 100]} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
