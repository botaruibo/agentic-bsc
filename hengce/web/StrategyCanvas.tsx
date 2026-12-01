import React, { useEffect, useRef, useState } from "react";
import { Icon } from "./DecisionBoard";
import {TacticProgress} from "./TacticProgress";
import { GoalMeasures, HealthSummary } from "./GoalMeasures";

const goalStatus = { met: "已达标", unmet: "待达标", unknown: "待确认" };
export function StrategyCanvas({ map, progress, person, open, version }) {
  const states = new Map(
    progress.map((p) => [p.goalId, p.snapshot?.status] as const),
  );
  return (
    <section
      className="strategy-canvas"
      aria-label="公司战略树形画板"
      tabIndex={0}
    >
      <div className="tree-layout">
        <div className="tree-root">
          <Icon name="目标与计划" />
          {map.name || "公司战略规划"}
          <HealthSummary goals={map.areas.flatMap(a => a.goals)} progress={progress} version={version}/>
        </div>
        <div className="tree-columns">
          {map.areas.map((a) => (
            <section key={a.id} className="tree-column">
              <header className="tree-area">
                <span className="tree-icon">
                  <Icon name="scope" />
                </span>
                <div>
                  <small>战略领域</small>
                  <h3>{a.name}</h3>
                </div>
                <span>{a.goals.length} 个目标</span>
              </header>
              <HealthSummary goals={a.goals} progress={progress} version={version}/>
              <div className="tree-goals">
                {a.goals.map((g) => (
                  <div key={g.id} className="tree-group">
                    <button className="tree-goal" onClick={() => open(g)}>
                      <small>
                        经营目标 · {person(g.definition.ownerUserId)}
                      </small>
                      <strong>{g.definition.name}</strong>
                      <span className="tree-facts">
                        <small>
                          {g.tactics.length} 个计划 ·{" "}
                          {g.definition.targets.length} 项指标
                        </small>
                        <span
                          className={"state " + (states.get(g.id) || "unknown")}
                        >
                          {goalStatus[states.get(g.id)] || "待填报"}
                        </span>
                      </span>
                      <GoalMeasures goal={g} progress={progress.find(p => p.goalId === g.id)} version={version}/>
                    </button>
                    {g.tactics.length > 0 && (
                      <div className="tree-tactics">
                        {g.tactics.map((t) => (
                          <button
                            className="tree-tactic"
                            key={t.id}
                            onClick={() => open(g, t)}
                          >
                            <small>行动计划 · {person(t.ownerUserId)}</small>
                            <strong>{t.name}</strong>
                            <TacticProgress plan={t}/>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {!a.goals.length && <p className="tree-empty">暂无可见目标</p>}
            </section>
          ))}
        </div>
        {!map.areas.length && <p className="tree-empty">暂无战略领域</p>}
      </div>
    </section>
  );
}

export function PlanDrawer({
  mapName,
  area,
  goal,
  plan,
  orgName,
  person,
  progress,
  version,
  close,
  edit,
  retire,
  children,
  error,
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [confirming,confirm]=useState(false),[pending,busy]=useState(false),[failure,fail]=useState("");
  const published=(plan||goal).lifecycle==="published", action=published?"作废":"删除", noun=plan?"计划":"目标";
  const hasChildren=!plan&&goal.tactics.length>0;
  useEffect(() => {
    const el = dialog.current,
      prior = document.activeElement as HTMLElement;
    el.showModal();
    return () => {
      el.close();
      if (prior?.isConnected) prior.focus();
    };
  }, []);
  const def = goal.definition,
    title = plan?.name || def.name,
    owner = person(plan?.ownerUserId || def.ownerUserId);
  return (
    <dialog
      ref={dialog}
      className="plan-drawer"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (
          e.target === dialog.current &&
          e.clientX < dialog.current.getBoundingClientRect().left
        )
          close();
      }}
    >
      <header className="drawer-top">
        <span>
          {mapName} / {area.name}
        </span>
        <button onClick={close} aria-label="关闭抽屉">
          ×
        </button>
      </header>
      <div className="drawer-body">
        <div className="drawer-tags">
          <span className="sop-ver">{plan ? "行动计划" : "经营目标"}</span>
          <span className="chip">{orgName(plan?.orgId || def.orgId)}</span>
          {plan?.restricted && <span className="chip">敏感计划</span>}
          <span className="chip">{published?"已发布":"未发布"}</span>
        </div>
        <h2>{title}</h2>
        <p>
          {plan ? "所属目标周期" : "目标周期"}　{def.periodStart} 至{" "}
          {def.periodEnd}
        </p>
        {children || (
          <>
            <div className="drawer-head">
              <h3>详情</h3>
              {edit && (
                <button className="primary" onClick={edit}>
                  {plan ? "编辑计划" : "编辑目标"}
                </button>
              )}
            </div>
            <dl className="drawer-facts">
              <div>
                <dt>负责人</dt>
                <dd>
                  <span className="avatar">{owner.slice(0, 1)}</span>
                  {owner}
                </dd>
              </div>
              <div>
                <dt>{plan ? "所属目标" : "所属领域"}</dt>
                <dd>{plan ? def.name : area.name}</dd>
              </div>
              {plan && (
                <div>
                  <dt>执行方法</dt>
                  <dd>
                    {plan.sopName
                      ? `${plan.sopName} · V${plan.sopVersionNo}`
                      : "未绑定 SOP"}
                  </dd>
                </div>
              )}
              <div>
                <dt>{plan ? "所属目标说明" : "目标说明"}</dt>
                <dd>{def.description || "暂无说明"}</dd>
              </div>
            </dl>
            {plan ? <TacticProgress plan={plan}/> : <><div className="drawer-head">
              <h3>目标进展</h3>
              <span className={"state " + (progress?.snapshot?.status || "unknown")}>
                {goalStatus[progress?.snapshot?.status] || "待填报"}
              </span>
            </div>
            <GoalMeasures goal={goal} progress={progress} version={version}/></>}
            {edit&&<section className="drawer-retire">
              {confirming?<div role="group" aria-label={`${action}确认`}>
                <h3>确认{action}{noun}「{title}」？</h3>
                <p>{published?"作废后将移出当前规划，不能再编辑；已发布版本仍可回放。":"删除后将移出当前规划，无法恢复。"}{!plan&&"当前目标的对齐关系也将解除。"}</p>
                <div className="row-actions"><button disabled={pending} autoFocus onClick={()=>{confirm(false);fail("");}}>取消</button>
                <button className="act-danger" disabled={pending} onClick={async()=>{busy(true);fail("");try{await retire(published);}catch(e){fail(e.message);}finally{busy(false);}}}>{pending?"处理中…":`确认${action}`}</button></div>
                {failure&&<p role="alert">{failure}</p>}
              </div>:<><button className="act-danger" disabled={hasChildren} onClick={()=>confirm(true)}>{action}{noun}</button>
                {hasChildren&&<p>请先处理目标下的有效行动计划。</p>}</>}
            </section>}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </dialog>
  );
}
