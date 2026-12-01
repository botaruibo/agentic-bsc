import React from "react";
import StrategyHierarchy from "./StrategyHierarchy";
export default function PlansPage(ctx) {
  const { tabbar,tab,d,manager,admin,btn,sopForm,safe,showSop,form,field,api,V,person,CatalogHead } = ctx;
  return (
      <>
        {tabbar(["战略模型", "SOP 库", "发布历史"])}
        {tab === "战略模型" ? (
          <StrategyHierarchy {...ctx}/>
        ) : tab === "SOP 库" ? (
          <>
            <CatalogHead
              kicker="方法库"
              title="标准作业方法"
              count={d.sops.length}
              action={manager && btn("创建 SOP", () => sopForm(), "btn-new")}
            />
            <div className="catalog-list">
              {d.sops.map((x) => (
                <article className="catalog-row sop-row" key={x.id}>
                  <span className="sop-ver">V{x.currentVersionNo}</span>
                  <div className="row-main">
                    <h3>{x.name}</h3>
                    <p>标准作业 · {x.stepCount} 个步骤</p>
                  </div>
                  <span
                    className={
                      "chip " + (x.status === "active" ? "chip-good" : "")
                    }
                  >
                    {x.status === "active" ? "可用" : "归档"}
                  </span>
                  <div className="row-actions">
                    {btn("查看 SOP", safe(() => showSop(x)), "act")}
                  </div>
                </article>
              ))}
              {!d.sops.length && (
                <div className="list-empty">
                  <h3>还没有 SOP</h3>
                  <p>先创建方法，再在行动计划中绑定版本。</p>
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <CatalogHead
              kicker="战略发布"
              title="发布历史"
              count={d.pubs.length}
              action={
                admin &&
                btn(
                  "发布战略规划",
                  () =>
                    form(
                      "发布战略规划",
                      [field("changeSummary", "发布说明")],
                      {},
                      (v) =>
                        api(
                          "/strategyMaps/company/versions",
                          "POST",
                          v,
                          d.map.revision,
                        ),
                    ),
                  "btn-new",
                )
              }
            />
            <div className="catalog-list">
              {d.pubs.map((v) => (
                <article className="catalog-row pub-row" key={v.id}>
                  <span className="pub-no">V{v.versionNo}</span>
                  <div className="row-main">
                    <h3>战略规划 V{v.versionNo}</h3>
                    <p>{v.publishedAt}</p>
                  </div>
                  <div className="row-actions">
                    {btn(
                      "回放",
                      safe(async () => {
                        let r = await api(
                          "/strategyMaps/company/versions/" + v.id,
                        );
                        V({
                          title: "历史规划 V" + v.versionNo,
                          body: r.tree.areas.map((a) => (
                            <article key={a.id}>
                              <h3>{a.name}</h3>
                              {a.goals.map((g) => (
                                <div key={g.id}>
                                  <b>{g.definition.name}</b>
                                  {g.tactics.map((t) => (
                                    <p key={t.id}>
                                      {t.name} · {person(t.ownerUserId)}{" "}
                                      {t.sopName}
                                    </p>
                                  ))}
                                </div>
                              ))}
                            </article>
                          )),
                        });
                      }),
                      "act",
                    )}
                  </div>
                </article>
              ))}
              {!d.pubs.length && (
                <div className="list-empty">
                  <h3>尚未发布战略规划</h3>
                  <p>发布后会保留每个版本的快照，可随时回放。</p>
                </div>
              )}
            </div>
          </>
        )}
      </>
  );
}
