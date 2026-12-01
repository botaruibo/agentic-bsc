import React, { useState } from "react";
import { DecisionBoard, Icon } from "./DecisionBoard";
import { measureCompletion } from "./measure-completion";
import { HealthSummary, shownMeasures, measurePeriod } from "./GoalMeasures";

function Card({ title, count, action, children }) {
  return (
    <section className="home-card">
      <header>
        <h2>
          {title}
          {count != null && <small>{count}</small>}
        </h2>
        {action}
      </header>
      {children}
    </section>
  );
}
function readStars(key) {
  try {
    const ids = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
}
export function HomeDashboard({
  account,
  roleLabel,
  navigate,
  openMetric,
  ...board
}) {
  const { d, goals, show } = board;
  const [scope, setScope] = useState<string | null>(null);
  const [manage, setManage] = useState(false);
  const storageKey = `hengce:favorites:${account.tenantId}:${account.userId}`;
  const [stars, setStars] = useState(() => readStars(storageKey));
  const favoriteGoals = goals.filter((g) => stars.includes(g.id));
  function toggle(id) {
    const next = stars.includes(id)
      ? stars.filter((x) => x !== id)
      : [...stars, id];
    setStars(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {}
  }
  const snapshots = new Map(
    d.progress.map((p) => [p.goalId, p.snapshot] as const),
  );
  const versions = new Map(
    d.context.metricVersions.map((m) => [m.versionId, m] as const),
  );
  const metrics = new Map(d.metrics.map((m) => [m.id, m] as const));
  const changes = new Map(),
    alerts = [];
  for (const g of goals) {
    const snap = snapshots.get(g.id);
    for (const t of g.definition.targets) {
      const m = versions.get(t.metricVersionId);
      if (!m) continue;
      const official = snap?.measures.find((v) => v.metricVersionId === m.versionId),
        v = shownMeasures(d.progress.find(p => p.goalId === g.id)).find(v => v.metricVersionId === m.versionId),
        item = { g, m, v };
      if (v?.observedAt) {
        const key = m.versionId + ":" + v.period;
        if (!changes.has(key) || changes.get(key).v.observedAt < v.observedAt)
          changes.set(key, item);
      }
      const reason =
        !official || official.freshness === "missing"
          ? "待填报"
          : official.freshness === "stale"
            ? "已过期"
            : measureCompletion(m, t, official).met === false
              ? "未达标"
              : measureCompletion(m, t, official).met == null ? "待确认" : null;
      if (reason) alerts.push({ ...item, reason });
    }
  }
  const updates = [...changes.values()]
    .sort((a, b) => b.v.observedAt.localeCompare(a.v.observedAt))
    .slice(0, 4);
  const metricClick = ({ m, g }) =>
    metrics.has(m.metricId) ? openMetric(metrics.get(m.metricId)) : show(g);
  const link = (text, click) => (
    <button className="home-link" onClick={click}>
      {text}
    </button>
  );
  const hour = new Date().getHours(),
    greeting =
      hour < 6
        ? "夜深了"
        : hour < 11
          ? "早上好"
          : hour < 14
            ? "中午好"
            : hour < 18
              ? "下午好"
              : "晚上好";
  const area = d.map.areas.find((a) => a.id === scope);
  if (scope !== null)
    return (
      <div className="home-wrap">
        <div className="home-back">
          {link("← 返回首页概览", () => setScope(null))}
          <strong>{area?.name || "全部目标"}</strong>
        </div>
        <DecisionBoard {...board} goals={area?.goals || goals} />
      </div>
    );
  return (
    <div className="home-wrap">
      <div className="home-greeting">
        <span className="avatar">{d.context.displayName.slice(0, 1)}</span>
        <h2>
          {greeting}，{d.context.displayName}
        </h2>
        <p>公司战略健康与变化 · {roleLabel}视角</p>
      </div>
      <div className="home-columns">
        <div className="home-column">
          <Card
            title="计划健康"
            action={
              <div>
                {link("目标清单", () => setScope("all"))}
                {link("查看计划", () => navigate("目标与计划"))}
              </div>
            }
          >
            <HealthSummary goals={goals} progress={d.progress} version={id => versions.get(id)}/>
            {d.map.areas.map((a) => {
              const n = a.goals.length,
                met = a.goals.filter(
                  (g) => snapshots.get(g.id)?.status === "met",
                ).length,
                unmet = a.goals.some(
                  (g) => snapshots.get(g.id)?.status === "unmet",
                ),
                pct = n ? Math.round((met / n) * 100) : null;
              return (
                <button
                  className="home-row home-health"
                  key={a.id}
                  onClick={() => setScope(a.id)}
                >
                  <span>
                    <b>{a.name}</b>
                    <small>
                      {n} 个目标 ·{" "}
                      {a.goals.reduce((s, g) => s + g.tactics.length, 0)} 项计划
                    </small>
                    <HealthSummary goals={a.goals} progress={d.progress} version={id => versions.get(id)}/>
                  </span>
                  <span className="home-rate" title={`目标达标率：${met}/${n}`}>
                    <span className="track">
                      <i style={{ width: `${pct || 0}%` }} />
                    </span>
                    <small>{pct == null ? "—" : `${pct}% 达标`}</small>
                  </span>
                  <mark
                    className={`state ${unmet ? "unmet" : n && met === n ? "met" : "unknown"}`}
                  >
                    {unmet ? "待达标" : n && met === n ? "已达标" : "待确认"}
                  </mark>
                </button>
              );
            })}
            {!d.map.areas.length && (
              <p className="home-empty">暂无可见的战略领域。</p>
            )}
          </Card>
          <Card
            title="指标异常"
            count={alerts.length}
            action={link("查看指标", () => navigate("指标"))}
          >
            <div className="home-alerts">
              {alerts.map(({ g, m, v, reason }) => (
                <button
                  className="home-row home-alert"
                  key={`${g.id}:${m.versionId}`}
                  onClick={() => metricClick({ m, g })}
                >
                  <span>
                    <b>{m.name}</b>
                    <small>
                      {g.definition.name} · V{m.versionNo}
                    </small>
                    <small>{measurePeriod(v)}</small>
                  </span>
                  <b>{v?.value != null ? `${v.value}${m.unit}` : "—"}</b>
                  <em>{reason}</em>
                </button>
              ))}
            </div>
            {!alerts.length && (
              <p className="home-empty">当前可见目标没有指标异常。</p>
            )}
          </Card>
        </div>
        <div className="home-column">
          <Card title="最近更新" action={<small>指标观测</small>}>
            {updates.map(({ m, v, g }) => (
              <button
                className="home-row home-feed"
                key={`${m.versionId}:${v.period}`}
                onClick={() => metricClick({ m, g })}
              >
                <span className="home-symbol">
                  <Icon name="指标" />
                </span>
                <span>
                  <b>
                    {m.name}　{v.value}
                    {m.unit}
                  </b>
                  <small>
                    {measurePeriod(v)} ·{" "}
                    {new Date(v.observedAt).toLocaleString("zh-CN", {
                      hour12: false,
                    })}
                  </small>
                </span>
              </button>
            ))}
            {!updates.length && (
              <p className="home-empty">当前可见目标尚无指标观测。</p>
            )}
          </Card>
          <Card
            title="收藏"
            action={link(manage ? "完成" : "管理收藏", () =>
              setManage(!manage),
            )}
          >
            {(manage ? goals : favoriteGoals).map((g) =>
              manage ? (
                <label className="home-check" key={g.id}>
                  <input
                    type="checkbox"
                    checked={stars.includes(g.id)}
                    onChange={() => toggle(g.id)}
                  />
                  {g.definition.name}
                </label>
              ) : (
                <button
                  className="home-row home-feed"
                  key={g.id}
                  onClick={() => show(g)}
                >
                  <span className="home-symbol">★</span>
                  <span>
                    <b>{g.definition.name}</b>
                    <small>
                      {board.orgName(g.definition.orgId)} ·{" "}
                      {board.person(g.definition.ownerUserId)}
                    </small>
                  </span>
                </button>
              ),
            )}
            {!(manage ? goals : favoriteGoals).length && (
              <p className="home-empty">
                {manage
                  ? "暂无可收藏的目标。"
                  : "尚未收藏目标，可在「管理收藏」中选择。"}
              </p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
