import React from "react";
import {TacticProgress} from "../TacticProgress";
import {Icon} from "../DecisionBoard";
import {StrategyCanvas} from "../StrategyCanvas";
import {GoalMeasures, HealthSummary} from "../GoalMeasures";
export default function StrategyHierarchy(ctx) {
  const { page, d, goals, admin, manager, area, viewMode, setViewMode, openPlan, orgName, person, safe, showGoal, canWrite, tacticForm, goalForm, btn, CatalogHead } = ctx;
    const planner=page==="目标与计划";
    const version = id => d.context.metricVersions.find(m => m.versionId === id);
    const progress = g => d.progress.find(p => p.goalId === g.id);
    return (
      <>
        <CatalogHead
          kicker="规划层级"
          title="公司战略规划"
          count={goals.length}
          action={<div className="row-actions">{planner&&<div className="planner-modes" role="group" aria-label="规划视图">
            <button aria-pressed={viewMode==="list"} onClick={()=>setViewMode("list")}>层级列表</button>
            <button aria-pressed={viewMode==="canvas"} onClick={()=>setViewMode("canvas")}><Icon name="对齐"/>树形画板</button>
          </div>}{admin && btn("创建领域", () => area(), "btn-new")}</div>}
        />
        <HealthSummary goals={goals} progress={d.progress} version={version}/>
        {planner && viewMode==="canvas" ? <StrategyCanvas map={d.map} progress={d.progress} person={person} open={openPlan} version={version}/> : d.map.areas.map((a, ai) => (
          <section className="panel area-panel" key={a.id}>
            <header className="area-head">
              <div className="area-title">
                <span className="area-no">
                  领域 {String(ai + 1).padStart(2, "0")}
                </span>
                <h3>{a.name}</h3>
              </div>
              {admin && (
                <div className="row-actions">
                  {btn("编辑领域", () => area(a), "act act-quiet")}
                  {btn("创建目标", () => goalForm(a), "act")}
                </div>
              )}
            </header>
            <HealthSummary goals={a.goals} progress={d.progress} version={version}/>
            <div className="goal-list">
              {a.goals.map((g) => (
                <article className="goal-row" key={g.id}>
                  <div className="goal-main">
                    <h4>{planner?<button className="planner-title" onClick={()=>openPlan(g)}>{g.definition.name}</button>:g.definition.name}</h4>
                    <p>
                      <span>{orgName(g.definition.orgId)}</span>
                      <i>·</i>
                      <span>{person(g.definition.ownerUserId)}</span>
                    </p>
                  </div>
                  <div className="row-actions goal-actions">
                    {btn(
                      "查看目标",
                      safe(() => showGoal(g)),
                      "act",
                    )}
                    {admin &&
                      btn("编辑目标", () => goalForm(a, g), "act")}
                    {manager &&
                      canWrite(g) &&
                      btn(
                        "创建行动计划",
                        safe(() => tacticForm(g)),
                        "act",
                      )}
                  </div>
                  <GoalMeasures goal={g} progress={progress(g)} version={version}/>
                  {g.tactics.map((t) => (
                    <div className="tactic" key={t.id}>
                      <button className="tactic-open" onClick={()=>openPlan(g,t)} aria-label={`查看计划：${t.name}`}>
                      <span className="tactic-tag">
                        行动计划{t.restricted ? " · 敏感" : ""}
                      </span>
                      <b>{t.name}</b>
                      <span className="tactic-meta">
                        {person(t.ownerUserId)}
                        {t.sopName && ` · ${t.sopName} V${t.sopVersionNo}`}
                      </span>
                      </button>
                      <span className="tactic-action">
                        {t.access === "manage" ? (
                          btn(
                            "编辑计划",
                            safe(() => { openPlan(g,t);return tacticForm(g,t); }),
                            "act",
                          )
                        ) : (
                          <small className="readonly-note">只读</small>
                        )}
                      </span>
                      <TacticProgress plan={t}/>
                    </div>
                  ))}
                </article>
              ))}
              {!a.goals.length && (
                <p className="list-empty">这个领域还没有目标。</p>
              )}
            </div>
          </section>
        ))}
      </>
    );
  }
