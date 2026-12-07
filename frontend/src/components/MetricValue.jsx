import { formatMetric } from "../utils";

export default function MetricValue({ value, unit = "", displayValue, fullValue }) {
  const missing = value == null || value === "" || !Number.isFinite(Number(value));
  const number = displayValue ?? (missing ? "—" : Number(value).toLocaleString("vi-VN", {
    maximumFractionDigits: 2, notation: Number(value) >= 10000 ? "compact" : "standard",
  }));
  const shownUnit = number === "—" ? "" : unit;
  const accessibleValue = fullValue ?? (missing ? "Chưa có dữ liệu" : formatMetric(value, unit));

  return <div className="metric-value" title={accessibleValue} aria-label={accessibleValue}>
    <strong>{number}</strong>
    {shownUnit && <small>{shownUnit}</small>}
  </div>;
}
