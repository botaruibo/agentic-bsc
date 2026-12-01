export const MAX_WINDOW_PERIODS = 1200;
export const windowOptions = [
  ["1", "最近 1 个周期"], ["2", "最近 2 个周期"],
  ["3", "最近 3 个周期"], ["4", "最近 4 个周期"],
  ["halfYear", "最近半年"], ["year", "最近一年"], ["custom", "自定义周期数"],
];
export function calculationWindow(rule) {
  const window = rule.window || "periods";
  // Old ratio displays used only the current period, regardless of stored n.
  const n = !rule.window && rule.fn === "ratio" ? 1 : Number(rule.n ?? 2);
  return { window, n };
}
export function validateCalculationWindow(rule, cadence?) {
  const {window, n} = calculationWindow(rule);
  if (!["periods", "halfYear", "year"].includes(window)) return "请选择有效的计算窗口";
  if (window === "periods" && (!Number.isInteger(n) || n < 1 || n > MAX_WINDOW_PERIODS))
    return `窗口期数须为 1–${MAX_WINDOW_PERIODS} 的整数`;
  if (window === "halfYear" && cadence === "年度")
    return "年度指标无法拆分为半年，请使用季度、月度或日度来源";
  return null;
}
export function calculationWindowLabel(rule) {
  const {window,n} = calculationWindow(rule);
  return window === "halfYear" ? "最近半年" : window === "year" ? "最近一年" : `最近 ${n} 期`;
}
