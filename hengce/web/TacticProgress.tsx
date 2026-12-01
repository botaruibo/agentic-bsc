import React from "react";

export function TacticProgress({plan}) {
  const value=plan.executionPercent;
  return <span className="tactic-progress">
    <span>计划执行进度</span>
    {value == null ? <small>未填报</small> : <>
      <progress aria-label={`${plan.name}执行进度`} value={value} max={100}/>
      <b>{value}%</b>
    </>}
  </span>;
}
