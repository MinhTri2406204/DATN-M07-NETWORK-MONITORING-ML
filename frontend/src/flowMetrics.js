export const FLOW_METRICS = [
  { key: "flow_duration", label: "Flow Duration", unit: "", description: "Thời lượng luồng theo đơn vị nguồn đo", color: "var(--chart-blue)" },
  { key: "flow_packets_s", label: "Flow Packets/s", unit: "packets/s", description: "Số gói tin mỗi giây", color: "var(--chart-green)" },
  { key: "flow_bytes_s", label: "Flow Bytes/s", unit: "bytes/s", description: "Số byte mỗi giây", color: "var(--chart-orange)" },
  { key: "tcp_ratio", label: "TCP ratio", unit: "%", ratio: true, color: "var(--chart-blue)" },
  { key: "udp_ratio", label: "UDP ratio", unit: "%", ratio: true, color: "var(--chart-green)" },
  { key: "icmp_ratio", label: "ICMP ratio", unit: "%", ratio: true, color: "var(--chart-orange)" },
  { key: "syn_ratio", label: "SYN ratio", unit: "%", ratio: true, color: "var(--chart-scenario-3)" },
];

export function flowDisplayValue(value, ratio = false) {
  if (value == null || typeof value === "boolean" || (typeof value === "string" && !value.trim())) return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0 || (ratio && numeric > 1)) return null;
  return ratio ? numeric * 100 : numeric;
}

export function formatFlowKpi(value, metric) {
  const numeric = flowDisplayValue(value, metric.ratio);
  if (numeric === null) return { number: "—", unit: "", fullValue: "Chưa có dữ liệu" };
  let displayed = numeric;
  let unit = metric.unit;
  if (metric.key === "flow_bytes_s") {
    const units = ["bytes/s", "kB/s", "MB/s", "GB/s", "TB/s", "PB/s", "EB/s"];
    let index = 0;
    while (displayed >= 1000 && index < units.length - 1) {
      displayed /= 1000;
      index += 1;
    }
    unit = units[index];
  }
  return {
    number: displayed.toLocaleString("vi-VN", { maximumFractionDigits: 2, notation: displayed >= 10000 ? "compact" : "standard" }),
    unit,
    fullValue: numeric.toLocaleString("vi-VN", { maximumFractionDigits: 2 }) + (metric.unit ? ` ${metric.unit}` : ""),
  };
}

export function flowChartData(metrics) {
  return metrics.map((metric) => ({
    ...metric,
    ...Object.fromEntries(FLOW_METRICS.map(({ key, ratio }) => [key, flowDisplayValue(metric[key], ratio)])),
  }));
}
