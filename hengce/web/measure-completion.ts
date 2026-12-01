import Decimal from "decimal.js";

type Metric = { direction: string };
type Target = { baseline?: string; target?: string; lower?: string; upper?: string };
type Observation = { value?: string | null; freshness?: string; isFallback?: boolean };
const decimal = (value: unknown) => {
  if (typeof value !== "string" || !/^-?\d+(\.\d+)?$/.test(value)) return null;
  const result = new Decimal(value);
  return result.isFinite() ? result : null;
};

/** Current UI projection only: historical snapshots remain server-owned. */
export function measureCompletion(
  metric?: Metric,
  target?: Target,
  observation?: Observation,
) {
  const unavailable = (label: string) => ({ percent: null, width: 0, met: null, label });
  if (observation?.value == null || observation.freshness === "missing")
    return unavailable("暂无有效观测");
  const value = decimal(observation.value);
  if (!value) return unavailable("观测值无效");
  if (!metric || !target) return unavailable("缺少衡量项配置");
  let ratio: Decimal;
  if (metric.direction === "range") {
    const lower = decimal(target.lower), upper = decimal(target.upper);
    if (!lower || !upper || lower.gt(upper)) return unavailable("区间配置无效");
    ratio = new Decimal(value.gte(lower) && value.lte(upper) ? 1 : 0);
  } else if (metric.direction === "milestone") {
    if (!value.eq(0) && !value.eq(1)) return unavailable("里程碑值须为 0 或 1");
    ratio = new Decimal(value.eq(1) ? 1 : 0);
  } else if (metric.direction === "up" || metric.direction === "down") {
    const baseline = decimal(target.baseline), goal = decimal(target.target);
    if (!baseline || !goal) return unavailable("请填写有效的基准值和目标值");
    if (goal.eq(baseline)) return unavailable("目标值不能等于基准值");
    if (metric.direction === "up" ? goal.lt(baseline) : goal.gt(baseline))
      return unavailable(`目标值须${metric.direction === "up" ? "高于" : "低于"}基准值`);
    ratio = value.minus(baseline).div(goal.minus(baseline));
  } else {
    return unavailable("衡量方向无效");
  }
  const percent = ratio.times(100);
  return {
    percent: percent.toFixed(2),
    width: Decimal.max(0, Decimal.min(100, percent)).toNumber(),
    met: ratio.gte(1),
    label: `${observation.isFallback ? "历史参考完成" : "完成"} ${percent.toDecimalPlaces(1).toString()}%${observation.freshness === "stale" ? "（观测已过期）" : ""}`,
  };
}
