import React from "react";
import {measureCompletion} from "./measure-completion";

export const shownMeasures = (progress) => progress?.displayMeasures || progress?.snapshot?.measures || [];
export const measurePeriod = (v) => v?.period
  ? `${v.period}${v.isFallback ? " · 最近有数据（历史参考）" : ""}` : "暂无周期数据";
export const targetText = (m, t) => m?.direction === "range"
  ? `${t.lower}–${t.upper}${m?.unit || ""}`
  : m?.direction === "milestone" ? "已达成"
  : `${m?.direction === "down" ? "≤" : "≥"} ${t.target}${m?.unit || ""}`;

export function GoalMeasures({goal, progress, version}) {
  const measures = shownMeasures(progress);
  return <span className="goal-measures">
    {goal.definition.targets.map(t => {
      const m = version(t.metricVersionId), v = measures.find(x => x.metricVersionId === t.metricVersionId);
      const completion = measureCompletion(m, t, v);
      return <span className="compact-measure" key={t.metricVersionId}>
        <span className="compact-measure-head"><b>{m?.name || "历史指标"}</b><small>{t.mandatory ? "必达" : "参考"} · V{m?.versionNo}</small></span>
        <span className="compact-measure-values"><span>实际 <b>{v?.value == null ? "—" : `${v.value}${m?.unit || ""}`}</b></span><span>目标 {targetText(m, t)}</span></span>
        <span className="track" aria-hidden="true"><i style={{width: `${completion.width}%`}}/></span>
        <small>{completion.label} · {completion.met == null ? "待确认" : completion.met ? "已达标" : "未达标"}</small>
        <small className="measure-period">{measurePeriod(v)}</small>
      </span>;
    })}
    {!goal.definition.targets.length && <small>尚未关联指标</small>}
  </span>;
}

export function HealthSummary({goals, progress, version}) {
  let met = 0, required = 0, measureMet = 0, unknown = 0;
  for (const g of goals) {
    const snap = progress.find(p => p.goalId === g.id)?.snapshot;
    if (snap?.status === "met") met++;
    for (const t of g.definition.targets.filter(t => t.mandatory)) {
      required++;
      const v = snap?.measures.find(x => x.metricVersionId === t.metricVersionId);
      const result = measureCompletion(version(t.metricVersionId), t, v);
      if (v?.freshness !== "fresh" || result.met == null) unknown++;
      else if (result.met) measureMet++;
    }
  }
  return <span className="health-summary">
    <span>目标达标 <b>{met}/{goals.length}</b>{goals.length ? ` · ${Math.round(met / goals.length * 100)}%` : ""}</span>
    <span>必达指标 <b>{measureMet}/{required}</b>{unknown > 0 && ` · ${unknown} 项待确认`}</span>
  </span>;
}
