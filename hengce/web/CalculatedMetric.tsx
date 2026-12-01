import React, { useEffect, useState } from "react";
import Decimal from "decimal.js";
import {calculationWindow, calculationWindowLabel, validateCalculationWindow, windowOptions, MAX_WINDOW_PERIODS} from "./calculation-window";

export const functionsById = {
  sum: "求和",
  avg: "平均值",
  max: "最大值",
  min: "最小值",
  ratio: "占比",
};
const source = (id, metrics) => metrics.find((m) => m.id === id);
export function formulaText(rule, metrics) {
  const a = source(rule.a, metrics)?.definition.name || "指标 A",
    b = source(rule.b, metrics)?.definition.name || "指标 B";
  return rule.fn === "ratio"
    ? `${calculationWindowLabel(rule)}：${a}合计 ÷ ${b}合计 × 100%`
    : `${functionsById[rule.fn]}（${a}，${calculationWindowLabel(rule)}）`;
}
function sources(rule, metrics) {
  const a = source(rule.a, metrics),
    b = source(rule.b, metrics);
  if (
    !a ||
    (rule.fn === "ratio" &&
      (!b ||
        a.id === b.id ||
        a.definition.cadence !== b.definition.cadence ||
        a.definition.unit !== b.definition.unit))
  )
    return null;
  return rule.fn === "ratio" ? [a, b] : [a];
}
export function useCalculation(rule, metrics, api) {
  const [state, set] = useState<{result:string;note:string;sum?:string}>({ result: "—", note: "请选择来源指标" });
  useEffect(() => {
    let active = true;
    const inputs = sources(rule, metrics);
    if (!inputs) {
      set({
        result: "—",
        note:
          rule.fn === "ratio"
            ? "请选择同周期、同单位的分子和分母"
            : "请选择来源指标",
      });
      return;
    }
    const issue = validateCalculationWindow(rule, inputs[0].definition.cadence);
    if (issue) {
      set({result:"—",note:issue});
      return;
    }
    const {window,n} = calculationWindow(rule);
    const query = `window=${window}&periodCount=${window === "periods" ? n : 4}`;
    set({ result: "—", note: "读取周期值…" });
    Promise.all(
      inputs.map((m) =>
        api(`/metrics/${m.id}?versionId=${encodeURIComponent(m.versionId)}&${query}`),
      ),
    )
      .then((data) => {
        if (!active) return;
        const ratio = rule.fn === "ratio", firstSeries = data[0].series;
        if (data.some(d => !d.seriesWindow || d.seriesWindow.window !== window ||
          !Array.isArray(d.series) || !d.series.length ||
          d.series.length !== d.seriesWindow.periodCount ||
          (window === "periods" && d.series.length !== n)) ||
          (ratio && (data[1].series.length !== firstSeries.length ||
            data[1].series.some((r,i) => r.period !== firstSeries[i].period)))) {
          set({ result: "—", note: "未能获取完整窗口，请刷新后重试" });
          return;
        }
        if (data.some(d => d.series.some(r => r.pendingConfirmation))) {
          set({result:"—",note:"窗口内存在待确认数据，请先确认来源指标"});
          return;
        }
        const missing = data.reduce((count,d) => count + d.series.filter(r => r.value == null || r.value === "").length,0);
        const series = data.map(d => d.series.map(r => new Decimal(r.value == null || r.value === "" ? "0" : r.value)));
        const values = series[0], totals = series.map(values => Decimal.sum(...values));
        if (ratio && totals[1].isZero()) {
          set({ result: "—", note: "分母为零，无法计算" });
          return;
        }
        const value = ratio
          ? totals[0].div(totals[1]).times(100)
          : rule.fn === "avg"
            ? Decimal.sum(...values).div(values.length)
            : rule.fn === "max"
              ? Decimal.max(...values)
              : rule.fn === "min"
                ? Decimal.min(...values)
                : Decimal.sum(...values);
        set({
          result:
            value.toDecimalPlaces(4).toFixed() +
            (ratio ? "%" : inputs[0].definition.unit),
          note: `${firstSeries.at(-1).period} 至 ${firstSeries[0].period} · 共 ${values.length} 期${missing ? ` · ${missing} 个缺失值按 0 计算` : ""}`,
          sum:rule.fn==="sum" && values.length <= 12 ? values.slice().reverse().map(v=>v.toFixed()).join(" + "):undefined,
        });
      })
      .catch(() => {
        if (active) set({ result: "—", note: "暂时无法读取来源指标" });
      });
    return () => {
      active = false;
    };
  }, [rule.fn, rule.a, rule.b, rule.n, rule.window, metrics, api]);
  return state;
}
export function CalcFields({ v, set, metrics, api }) {
  const rule = v.rule || { fn: "sum", n: 2, a: "", b: "", window:"periods" },
    update = (p) => set({ ...v, rule: { ...rule, ...p } });
  const result = useCalculation(rule, metrics, api),
    a = source(rule.a, metrics);
  const currentWindow = calculationWindow(rule);
  const selectedWindow = currentWindow.window === "periods"
    ? rule.customWindow || ![1,2,3,4].includes(currentWindow.n) ? "custom" : String(currentWindow.n)
    : currentWindow.window;
  function picker(key, label, opts) {
    return (
      <label>
        {label}
        <select
          required
          value={rule[key]}
          onChange={(e) =>
            update(
              key === "a"
                ? { a: e.target.value, b: "" }
                : { [key]: e.target.value },
            )
          }
        >
          <option value="">请选择指标</option>
          {opts.map((m) => (
            <option key={m.id} value={m.id}>
              {m.definition.name} · {m.definition.unit} · V{m.versionNo}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <>
      <label>
        指标名称
        <input
          required
          maxLength={80}
          value={v.name || ""}
          onChange={(e) => set({ ...v, name: e.target.value })}
        />
      </label>
      <label>
        计算函数
        <select
          value={rule.fn}
          onChange={(e) => update({ fn: e.target.value, ...currentWindow })}
        >
          {Object.entries(functionsById).map(([k, n]) => (
            <option key={k} value={k}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <label>达标方向
        <select value={["up","down","range"].includes(v.direction)?v.direction:"up"} onChange={e=>set({...v,direction:e.target.value})}>
          <option value="up">越高越好</option><option value="down">越低越好</option><option value="range">区间达标</option>
        </select>
      </label>
      {picker("a", rule.fn === "ratio" ? "分子指标" : "来源指标", metrics)}
      {rule.fn === "ratio" && (
        picker(
          "b",
          "分母指标",
          metrics.filter(
            (m) =>
              m.id !== a?.id &&
              m.definition.unit === a?.definition.unit &&
              m.definition.cadence === a?.definition.cadence,
          ),
        )
      )}
      <p className="calculation-cadence">统计周期：{a?.definition.cadence || "随来源指标"} · 窗口包含当前周期</p>
        <label>
          计算窗口
          <select
            value={selectedWindow}
            onChange={(e) => {
              const value = e.target.value;
              update(value === "custom"
                ? {window:"periods",n:currentWindow.n,customWindow:true}
                : value === "halfYear" || value === "year"
                  ? {window:value,customWindow:false}
                  : {window:"periods",n:Number(value),customWindow:false});
            }}
          >
            {windowOptions.map(([key,label]) => (
              <option key={key} value={key} disabled={key === "halfYear" && a?.definition.cadence === "年度"}>
                {label}
              </option>
            ))}
          </select>
        </label>
      {selectedWindow === "custom" && <label>窗口期数
        <input type="number" required min={1} max={MAX_WINDOW_PERIODS} step={1} value={rule.n ?? ""}
          onChange={e=>update({window:"periods",n:e.target.value === "" ? "" : Number(e.target.value),customWindow:true})}/>
        <small>按来源的{a?.definition.cadence || "统计"}周期，支持 1–{MAX_WINDOW_PERIODS} 期。</small>
      </label>}
      {a?.definition.cadence === "年度" && <small>年度数据无法拆分为半年；最近一年对应 1 个年度周期。</small>}
      <div className="calc-preview" aria-live="polite">
        <small>公式预览</small>
        <b>{formulaText(rule, metrics)}</b>
        <strong>{rule.fn==="sum"?"合计：":""}{result.sum ? `${result.sum} = ` : ""}{result.result}</strong>
        <small>{result.note}</small>
      </div>
      <p>空周期按 0 参与计算，平均值除以完整窗口期数；占比按窗口内分子合计 ÷ 分母合计计算，分母为 0 时不计算。保存后可绑定目标，来源版本与窗口随口径保存。</p>
    </>
  );
}
export function CalcTile({ rule, metrics, api, edit, actions }) {
  const result = useCalculation(rule, metrics, api);
  return (
    <article className="metric-row lib-tile">
      <div className="lib-type"><button className="lib-edit" onClick={edit} title="编辑计算口径">✎　计算</button>{actions&&<details className="lib-more" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))e.currentTarget.open=false}}><summary aria-label={`${rule.name}的操作`}>•••</summary><div className="lib-menu" onClick={e=>{e.currentTarget.closest("details").open=false}}>{actions}</div></details>}</div>
      <h3 className="lib-name">
        <button onClick={edit} title={formulaText(rule, metrics)}>
          {rule.name}
        </button>
      </h3>
      <div className="lib-value">{result.result}</div>
      <div className="lib-delta">{result.sum?`${result.sum} · `:""}{result.note}</div>
      <div className="lib-foot">
        <span>ƒ</span>
        <span>{functionsById[rule.fn]}</span>
      </div>
    </article>
  );
}
