import React from "react";
import StrategyHierarchy from "./StrategyHierarchy";
import TeamsPage from "./TeamsPage";
export default function AdminPage(ctx) {
  const { tabbar,tab,admin,d,btn,memberForm,orgName,names,form,field,api,when,CatalogHead } = ctx;
  return (
      <>
        {tabbar(
          admin
            ? ["战略模型", "成员", "角色权限", "组织结构", "工作区", "操作记录"]
            : ["成员"],
        )}
        {tab === "战略模型" ? (
          <StrategyHierarchy {...ctx}/>
        ) : tab === "组织结构" ? (
          <TeamsPage {...ctx}/>
        ) : tab === "成员" ? (
          <>
            <CatalogHead
              kicker="成员与权限"
              title="成员目录"
              count={d.users.length}
              action={admin && btn("添加成员", () => memberForm(), "btn-new")}
            />
            <div className="catalog-list">
              {d.users.map((u) => (
                <article className="catalog-row member-row" key={u.id}>
                  <span className="avatar" aria-hidden="true">
                    {u.displayName.slice(0, 1)}
                  </span>
                  <div className="row-main">
                    <h3>{u.displayName}</h3>
                    <p>{u.email}</p>
                  </div>
                  <div className="member-end">
                    <div className="member-tags">
                      <span className="chip">{names[u.role]}</span>
                      <span className="chip">{orgName(u.orgId)}</span>
                      <span
                        className={
                          "chip " + (u.status === "active" ? "chip-good" : "")
                        }
                      >
                        {u.status === "active" ? "启用" : "停用"}
                      </span>
                    </div>
                    {u.id === "admin" ? (
                      <span className="chip chip-fixed">固定账号</span>
                    ) : (
                      admin && (
                        <div className="row-actions">
                          {btn("编辑成员", () => memberForm(u), "act")}
                        </div>
                      )
                    )}
                  </div>
                </article>
              ))}
            </div>
          </>
        ) : tab === "角色权限" ? (
          <>
            <CatalogHead
              kicker="权限矩阵"
              title="角色权限"
              count={d.roles.length}
            />
            <div className="catalog-list">
              {d.roles.map((r) => (
                <article className="catalog-row role-row" key={r.code}>
                  <div className="row-main">
                    <div className="row-head">
                      <h3>{r.label}</h3>
                      <span className="chip">{r.permissions.length} 项权限</span>
                    </div>
                    <div className="perm-list">
                      {r.permissions.map((p) => (
                        <span className="perm" key={p}>
                          {p}
                        </span>
                      ))}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </>
        ) : tab === "工作区" ? (
          <section className="panel workspace-panel">
            <header className="area-head">
              <div className="ws-title">
                <small className="catalog-kicker">工作区配置</small>
                <h2>{d.workspace.name}</h2>
              </div>
              <div className="row-actions">
                {btn(
                  "编辑工作区",
                  () =>
                    form(
                      "编辑工作区",
                      [
                        field("timezone", "时区"),
                        field("fiscalStartMonth", "财年起始月", "number"),
                        field("updateCadence", "更新频率"),
                        field("reviewTemplate", "复盘模板"),
                      ],
                      d.workspace,
                      (v) =>
                        api(
                          "",
                          "PUT",
                          {
                            name: v.name,
                            timezone: v.timezone,
                            fiscalStartMonth: +v.fiscalStartMonth,
                            updateCadence: v.updateCadence,
                            reviewTemplate: v.reviewTemplate,
                          },
                          v.revision,
                        ),
                    ),
                  "act",
                )}
              </div>
            </header>
            <dl className="fact-grid">
              <div>
                <dt>时区</dt>
                <dd>{d.workspace.timezone}</dd>
              </div>
              <div>
                <dt>更新频率</dt>
                <dd>{d.workspace.updateCadence}</dd>
              </div>
              <div>
                <dt>财年起始月</dt>
                <dd>{d.workspace.fiscalStartMonth} 月</dd>
              </div>
              <div className="wide">
                <dt>复盘模板</dt>
                <dd>{d.workspace.reviewTemplate}</dd>
              </div>
            </dl>
          </section>
        ) : (
          <>
            <CatalogHead
              kicker="安全审计"
              title="操作记录"
              count={d.audit.length}
            />
            <div className="catalog-list">
              {d.audit.map((x) => (
                <article className="catalog-row audit-row" key={x.id}>
                  <span className="audit-dot" aria-hidden="true" />
                  <span className="audit-op">{x.operation}</span>
                  <time className="audit-time">{when(x.createdAt)}</time>
                </article>
              ))}
              {!d.audit.length && (
                <div className="list-empty">
                  <h3>暂无操作记录</h3>
                  <p>管理动作会按时间顺序记录在这里。</p>
                </div>
              )}
            </div>
          </>
        )}
      </>

  );
}
