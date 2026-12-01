import React from "react";
export default function AlignmentsPage(ctx) {
  const { d,admin,btn,form,select,gopts,api,CatalogHead } = ctx;
  return (
      <div className="align-view"><section className="align-relations">
        <CatalogHead kicker="目标关系" title="目标支撑关系" count={d.align.links.length} action={            admin &&
            btn(
              "新增对齐",
              () =>
                form(
                  "新增对齐",
                  [
                    select("fromGoalId", "支撑目标", gopts),
                    select("toGoalId", "被支撑目标", gopts),
                  ],
                  {},
                  (v) => api("/strategyMaps/company/alignments", "POST", v),
                ),
              "btn-new",
            )} />
        <div className="catalog-list">{d.align.links.map(l=><article className="catalog-row align-row" key={l.id}>
          <div className="align-path"><span>{d.align.goals.find(g=>g.id===l.fromGoalId)?.name}</span><span className="align-arrow" aria-hidden="true">→</span><span className="to">{d.align.goals.find(g=>g.id===l.toGoalId)?.name}</span></div>
          {admin&&<div className="row-actions">{btn(
                    "移除对齐",
                    () =>
                      form("移除对齐", [], {}, () =>
                        api(
                          "/alignments/" + l.id,
                          "DELETE",
                          undefined,
                          d.map.revision,
                        ),
                      ),
                    "act act-danger",
                  )}</div>}</article>)}
          {!d.align.links.length&&<div className="list-empty"><h3>还没有对齐关系</h3><p>用对齐说明一个目标如何支撑另一个目标。</p></div>}
        </div></section><section className="align-reference"><div className="catalog-head catalog-head-sub"><div><small className="catalog-kicker">目标清单</small><h2>可对齐目标</h2></div></div>
        <div className="catalog-list">{d.align.goals.map(x=><article className="catalog-row ref-row" key={x.id}><span className="ref-dot" aria-hidden="true"/><div className="row-main"><h3>{x.name}</h3><p>{x.orgName}</p></div></article>)}</div></section>
      </div>
  );
}
