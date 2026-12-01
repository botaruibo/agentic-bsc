import React, { useEffect, useRef, useState } from "react";
import { CalcTile } from "./CalculatedMetric";

const groups = ["全部", "已连接", "手动", "计算"];
const groupOf = (m) =>
  ({ manual: "手动", connected: "已连接", calculated: "计算" })[
    m.definition.type
  ] || m.definition.type;
function Glyph({ link = false }) {
  return (
    <svg
      aria-hidden="true"
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path
        d={
          link
            ? "M10 13a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-2 2 M14 11a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l2-2"
            : "m4 16 11-11a2.5 2.5 0 0 1 4 4L8 20l-5 1z M14 6l4 4"
        }
      />
    </svg>
  );
}
function Tile({ m, api, show, edit, actions }) {
  const ref = useRef(null),
    [series, setSeries] = useState(null),
    [display, setDisplay] = useState(null),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setSeries(null);
    setDisplay(null);
    setFailed(false);
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        api(`/metrics/${m.id}?versionId=${encodeURIComponent(m.versionId)}`)
          .then((x) => {
            if (active) { setSeries(x.series); setDisplay(x.displayValue); }
          })
          .catch(() => {
            if (active) setFailed(true);
          });
      },
      { rootMargin: "120px" },
    );
    io.observe(ref.current);
    return () => {
      active = false;
      io.disconnect();
    };
  }, [m, api]);
  const now = display || series?.[0], prev = series?.[1],
    ratio =
      !now?.isFallback && now?.value != null && prev?.value != null && Number(prev.value) !== 0
        ? ((Number(now.value) - Number(prev.value)) /
            Math.abs(Number(prev.value))) *
          100
        : null;
  const delta =
    ratio != null && Number.isFinite(ratio) ? Number(ratio.toFixed(2)) : null;
  const period =
    { 日度: "较上日", 月度: "较上月", 季度: "较上季", 年度: "较上年" }[
      m.definition.cadence
    ] || "较上期";
  return (
    <article ref={ref} className="metric-row lib-tile">
      <div className="lib-type">
        {edit ? <button className="lib-edit" type="button" title="编辑口径" aria-label={`编辑口径：${m.definition.name}`} onClick={()=>edit(m)}><Glyph />{groupOf(m)}</button> : <><Glyph />{groupOf(m)}</>}
        <details
          className="lib-more"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget))
              e.currentTarget.open = false;
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.currentTarget.open = false;
              e.currentTarget.querySelector("summary").focus();
            }
          }}
        >
          <summary aria-label={`${m.definition.name}的操作`}>•••</summary>
          <div
            className="lib-menu"
            onClick={(e) => {
              e.currentTarget.closest("details").open = false;
            }}
          >
            <small>
              {m.code} · V{m.versionNo}
            </small>
            {actions(m)}
          </div>
        </details>
      </div>
      <h3 className="lib-name" aria-label={m.definition.name}>
        <button
          aria-label="查看指标"
          title={m.definition.name}
          onClick={() => show(m)}
        >
          {m.definition.name}
        </button>
      </h3>
      <div className="lib-value">
        {now?.value == null ? "—" : `${now.value}${m.definition.unit}`}
      </div>
      {now?.period && <small className="measure-period">{now.period}{now.isFallback ? " · 最近有数据" : ""}</small>}
      <div
        className={"lib-delta " + (delta > 0 ? "up" : delta < 0 ? "down" : "")}
      >
        {now?.isFallback ? "本期未填报 · 显示历史值" : now?.calculationNote || (delta == null
          ? failed
            ? "读取失败"
            : !series
              ? "读取中…"
              : now?.pendingConfirmation
                ? "待确认"
                : now?.value == null
                  ? "本期暂无数据"
                  : "暂无可比数据"
          : `${delta > 0 ? "↑ +" : delta < 0 ? "↓ " : ""}${delta}% ${period}`)}
      </div>
      <div className="lib-foot">
        <Glyph link />
        <span title={m.definition.sourceName}>
          {m.definition.sourceName || groupOf(m)}
        </span>
      </div>
    </article>
  );
}
export function MetricTiles({
  metrics,
  api,
  show,
  edit,
  actions,
  formulas,
  editFormula,
}) {
  const [group, set] = useState("全部"),
    visible = metrics.filter((m) => !formulas.some(r=>r.baseMetricId===m.id) && (group === "全部" || groupOf(m) === group));
  return (
    <>
      <div className="lib-filters" aria-label="指标类型">
        {groups.map((g) => (
          <button key={g} aria-pressed={g === group} onClick={() => set(g)}>
            {g}
          </button>
        ))}
      </div>
      <div className="lib-grid">
        {["全部", "计算"].includes(group) &&
          formulas.map((rule) => (
            <CalcTile
              key={rule.id}
              rule={rule}
              metrics={metrics}
              api={api}
              edit={() => editFormula(rule)}
              actions={rule.baseMetricId?actions(metrics.find(m=>m.id===rule.baseMetricId),true):null}
            />
          ))}
        {visible.map((m) => (
          <Tile key={m.id} m={m} api={api} show={show} edit={edit} actions={actions} />
        ))}
      </div>
      {!visible.length &&
        !(["全部", "计算"].includes(group) && formulas.length) && (
          <p className="list-empty">
            {metrics.length ? `暂无${group}指标` : "还没有指标"}
          </p>
        )}
    </>
  );
}
