import React from "react";
import {MetricTiles} from "../MetricTiles";
export default function MetricsPage(ctx) {
  const { d, formulas, admin, btn, metricForm, api, showMetric, metricObservation, relatedGoals, showMetricLinks, CatalogHead } = ctx;
  return (
      <>
        <CatalogHead kicker="指标口径" title="指标目录" count={d.metrics.length+formulas.filter(r=>!r.baseMetricId).length} action={admin && btn("创建指标", () => metricForm(), "btn-new")} />
        <MetricTiles metrics={d.metrics} formulas={formulas.filter(r=>!r.baseMetricId||d.metrics.some(m=>m.id===r.baseMetricId))} editFormula={r=>metricForm(d.metrics.find(m=>m.id===r.baseMetricId),r)} api={api} show={showMetric} edit={admin?metricForm:undefined} actions={(m,computed=false)=><>
          {!computed && m.canWrite && btn("填报", () => metricObservation(m), "act")}
          {btn(`关联目标（${relatedGoals(m).length}）`, () => showMetricLinks(m), "act")}
          {admin && btn("编辑口径", () => metricForm(m), "act")}
        </>}/>

      </>
  );
}
