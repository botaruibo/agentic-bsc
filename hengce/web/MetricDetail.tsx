import React, { useEffect, useState } from "react";
import {functionsById} from "./CalculatedMetric";
import {calculationWindowLabel} from "./calculation-window";
import {measurePeriod} from "./GoalMeasures";
export const aggregationLabels = { latest: "最新值", sum: "求和", avg: "平均值" };

export function MetricDetail({ metric, api, list, observe, viewGoal, timezone }) {
  const [versionId, setVersion] = useState(metric.versionId);
  const [data, setData] = useState(null);
  const [history, setHistory] = useState([]);
  const [onlySelected, setOnlySelected] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setData(null);
    setError("");
    Promise.all([
      api(`/metrics/${metric.id}?versionId=${encodeURIComponent(versionId)}`),
      list(`/metrics/${metric.id}/observations`),
    ]).then(([detail, observations]) => {
      if (active) { setData(detail); setHistory(observations); }
    }).catch(e => active && setError(e.message));
    return () => { active = false; };
  }, [metric.id, versionId]);
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p>正在读取指标…</p>;
  const d = data.definition, display = data.displayValue || data.series[0];
  const replaced = new Set(history.map(o => o.input.supersedesId).filter(Boolean));
  const visibleHistory = onlySelected ? history.filter(o => o.input.metricVersionId === versionId) : history;
  const versions = new Map(data.versions.map(v => [v.versionId, v]));
  const sid = versions.get(versionId)?.seriesId;
  const characters = Array.from(data.code as string);
  return <div className="metric-detail">
    <div className="bar metric-identity">
      <span className="metric-identifier" title={data.code} aria-label={`指标编码：${data.code}`}>
        {characters.length > 50 ? characters.slice(0, 49).join("") + "…" : data.code}
      </span>
      <label className="version-picker">口径版本
        <select value={versionId} onChange={e => setVersion(e.target.value)}>
          {data.versions.map(v => <option value={v.versionId} key={v.versionId}>V{v.versionNo}</option>)}
        </select>
      </label>
    </div>
    <p>{d.definition}</p>
    <dl className="metric-facts">
      <div><dt>类型</dt><dd>{d.type === "calculated" ? "计算" : "手动"}</dd></div>
      <div><dt>来源</dt><dd>{d.type==="calculated"?"计算":"手动"} · {d.sourceName}</dd></div>
      <div><dt>关联衡量项</dt><dd>{data.measures.length ? data.measures.map(m =>
        <button className="act act-quiet" key={m.id} onClick={() => viewGoal(m.goalId)}>
          {m.goalName}{m.metricVersionId !== versionId ? "（引用其他版本）" : ""}
        </button>) : "暂无关联"}</dd></div>
      <div><dt>汇总方式</dt><dd>{d.cadence} · {aggregationLabels[d.aggregation]}</dd></div>
    </dl>
    {d.calculation && <p>计算口径：{functionsById[d.calculation.fn]} · {calculationWindowLabel({window:d.calculation.window,n:d.calculation.periodCount})} · 来源版本固定；请在来源指标填报。</p>}
    {sid && <p>共用原始填报的口径：{data.versions.filter(v=>v.seriesId===sid).map(v=>`V${v.versionNo}`).join("、")}。周期数值按该序列取数；下方记录标注实际填报版本。</p>}
    {data.pendingPeriods.length > 0 && <div className="metric-conflicts">
      <h3>旧数据待确认</h3>
      <p>以下周期原先存在不同目标的不同数值，暂不参与达标计算。请核对原始台账后填报统一值。</p>
      {data.pendingPeriods.map(p => <div className="bar" key={p.period}>
        <span>{p.period} · {p.sourceCount} 份旧记录</span>
        {data.canWrite && <button className="act" onClick={() => observe(data, null, p.period)}>确认周期值</button>}
      </div>)}
    </div>}
    <div className="register"><h3>近期数值</h3>
      {data.canWrite && <button className="primary" onClick={() => observe(data)}>填报指标</button>}
    </div>
    <div className="metric-latest">
      <span>{display?.isFallback ? "最近有数据" : "本期数值"} <strong>{display?.value == null ? "—" : `${display.value}${d.unit}`}</strong></span>
      <small>{measurePeriod(display)}{display?.pendingConfirmation ? " · 待确认" : display?.freshness === "stale" ? " · 观测已过期" : ""}</small>
      {display?.isFallback && <small>本期未填报，以下周期明细保留空值。</small>}
    </div>
    <table className="metric-series">
      <caption className="sr-only">当前口径版本最近四个周期的汇总值</caption>
      <thead><tr><th scope="col">业务周期</th><th scope="col">数值</th><th scope="col">状态</th></tr></thead>
      <tbody>{data.series.map((p, i) => <tr key={p.period}>
        <th scope="row">{p.period}{i === 0 ? "（当前）" : ""}</th>
        <td>{p.value === null ? "—" : `${p.value}${d.unit}`}</td>
        <td>{p.pendingConfirmation ? "待确认" : { missing: "暂无数据", stale: "已过期", fresh: "有效" }[p.freshness]}
          {p.calculationNote && <small style={{display:"block"}}>{p.calculationNote}</small>}</td>
      </tr>)}</tbody>
    </table>
    <div className="bar metric-history-heading">
      <h3>观测与证据 · {visibleHistory.length} 条</h3>
      <label className="version-picker">记录范围
        <select value={onlySelected ? "selected" : "all"} onChange={e => setOnlySelected(e.target.value === "selected")}>
          <option value="all">全部口径版本</option><option value="selected">仅在 V{data.versionNo} 填报</option>
        </select>
      </label>
    </div>
    {!visibleHistory.length && <p>{onlySelected && history.length ? `V${data.versionNo} 无填报记录，其他版本共 ${history.length} 条。` : d.type==="calculated"?"数值由固定来源版本自动计算，计算指标不接受手工填报。":"还没有独立观测记录。"}</p>}
    {visibleHistory.map(o => {
      const selected = o.input.metricVersionId === versionId;
      const v = versions.get(o.input.metricVersionId);
      return <article key={o.id}>
      <div className="bar">
        <strong>{o.input.value}{v?.unit ?? (selected ? d.unit : "")} · {o.input.period} · V{v?.versionNo}</strong>
        {replaced.has(o.id) && <span className="chip">已被更正</span>}
        {sid && sid===v?.seriesId && !replaced.has(o.id) && data.canWrite && <button className="act" onClick={() => observe(data, o)}>更正</button>}
        {!selected && <button className="act" onClick={() => setVersion(o.input.metricVersionId)}>查看 V{v?.versionNo} 口径</button>}
      </div>
      <p>{o.input.evidenceRef}</p>
      <small>观测时间 {new Date(o.input.observedAt).toLocaleString("zh-CN", { timeZone: timezone, hour12: false })} · {timezone}</small>
    </article>; })}
  </div>;
}
