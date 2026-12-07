import { useMemo } from "react";
import { FLOW_METRICS, flowChartData, formatFlowKpi } from "../flowMetrics";
import MetricChart from "./MetricChart";
import MetricValue from "./MetricValue";

const FLOW_FIELDS = FLOW_METRICS.filter((metric) => !metric.ratio);
const RATIO_FIELDS = FLOW_METRICS.filter((metric) => metric.ratio);
const formatAxis = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format;

export function FlowMetricCards({ latest, fields = FLOW_FIELDS }) {
  return fields.map((metric) => {
    const value = formatFlowKpi(latest?.[metric.key], metric);
    return <article className="kpi-card flow-kpi-card" key={metric.key}>
      <span>{metric.label}</span>
      <MetricValue displayValue={value.number} unit={value.unit} fullValue={value.fullValue} />
    </article>;
  });
}

export function FlowMetricCharts({ metrics }) {
  const data = useMemo(() => flowChartData(metrics), [metrics]);
  return FLOW_FIELDS.map(({ key, label, description, unit, color }) => <MetricChart key={key}
    title={label} description={description} data={data.some((row) => row[key] !== null) ? data : []}
    lines={[{ dataKey: key, name: label, color }]} unit={unit} axisUnit="" axisTickFormatter={formatAxis} />);
}

export default function FlowMetricsPanel({ latest, metrics, group = "all" }) {
  const showFlow = group !== "ratio";
  const showRatios = group !== "flow";
  const data = useMemo(() => flowChartData(metrics), [metrics]);
  const availableData = (fields) => data.some((row) => fields.some(({ key }) => row[key] !== null)) ? data : [];

  return <>
    <section aria-label={group === "flow" ? "Chỉ số flow gần nhất" : group === "ratio" ? "Tỷ lệ giao thức gần nhất" : "Chỉ số flow và tỷ lệ giao thức gần nhất"} className="flow-kpi-layout">
      {[{ fields: FLOW_FIELDS, name: "Chỉ số flow", grid: "flow" }, { fields: RATIO_FIELDS, name: "Tỷ lệ giao thức", grid: "ratio" }].filter(({ grid }) => grid === "flow" ? showFlow : showRatios).map(({ fields, name, grid }) =>
        <div role="group" aria-label={name} className={`flow-kpi-grid flow-kpi-grid--${grid}`} key={grid}>
          <FlowMetricCards latest={latest} fields={fields} />
        </div>)}
    </section>
    <div className="charts-grid">
      {showFlow && <FlowMetricCharts metrics={metrics} />}
      {showRatios && <MetricChart title="Tỷ lệ TCP / UDP / ICMP / SYN"
        description="Tỷ lệ từng chỉ số"
        data={availableData(RATIO_FIELDS)} unit="%" domain={[0, 100]}
        lines={RATIO_FIELDS.map(({ key, label, color }) => ({ dataKey: key, name: label, color }))} />}
    </div>
  </>;
}
