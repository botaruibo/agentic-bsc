import React, { useState } from "react";

export function threshold(t, m) {
  if (m?.direction === "milestone") return "完成里程碑";
  const unit = m?.unit || "";
  if (m?.direction === "range") return `${t.lower}–${t.upper}${unit}`;
  return `${m?.direction === "down" ? "≤" : "≥"} ${t.target}${unit}`;
}

export function MetricGoalLinks({
  links,
  available,
  admin,
  edit,
  view,
  orgName,
}) {
  const [selected, select] = useState("");
  return (
    <>
      <p>以下为当前可见的目标；每个目标按其绑定的口径版本计算。</p>
      {links.length === 0 && <p>还没有可见目标关联这项指标。</p>}
      {links.map(({ goal, bindings }) => (
        <article key={goal.id}>
          <strong>{goal.definition.name}</strong>
          <small> · {orgName(goal.definition.orgId)}</small>
          {bindings.map(({ target, metric }) => (
            <p key={target.metricVersionId}>
              {metric.name} · V{metric.versionNo} · {threshold(target, metric)}{" "}
              · {target.mandatory ? "必达" : "参考"}
            </p>
          ))}
          <div className="row-actions">
            <button onClick={() => view(goal)}>查看目标</button>
            {admin && <button onClick={() => edit(goal)}>管理关联</button>}
          </div>
        </article>
      ))}
      {admin && available.length > 0 && (
        <footer>
          <label>
            选择未关联的目标
            <select value={selected} onChange={(e) => select(e.target.value)}>
              <option value="">请选择</option>
              {available.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.definition.name} · {orgName(g.definition.orgId)}
                </option>
              ))}
            </select>
          </label>
          <button
            className="primary"
            disabled={!selected}
            onClick={() =>
              edit(
                available.find((g) => g.id === selected),
                true,
              )
            }
          >
            设置关联
          </button>
        </footer>
      )}
    </>
  );
}
