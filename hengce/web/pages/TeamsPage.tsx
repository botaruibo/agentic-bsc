import React from "react";
import {Icon} from "../DecisionBoard";
export default function TeamsPage(ctx) {
  const { d, manager, admin, orgName, orgForm, btn, CatalogHead } = ctx;
    return (
      <>
        <CatalogHead
          kicker="组织架构"
          title="组织目录"
          count={d.org.length}
          action={manager && btn("创建团队", () => orgForm(), "btn-new")}
        />
        <div className="catalog-list">
          {d.org.map((o) => (
            <article className="catalog-row org-row" key={o.id}>
              <span className="org-badge" aria-hidden="true">
                <Icon name="团队" />
              </span>
              <div className="row-main">
                <h3>{o.name}</h3>
                <p>{o.parentId ? "上级 " + orgName(o.parentId) : "公司根组织"}</p>
              </div>
              <span className="org-count">
                <strong>{o.memberCount}</strong>
                <small>名成员</small>
              </span>
              {admin && o.parentId && (
                <div className="row-actions">
                  {btn("编辑团队", () => orgForm(o), "act")}
                </div>
              )}
            </article>
          ))}
        </div>
      </>
    );
  }
