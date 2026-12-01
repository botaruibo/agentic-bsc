import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
import {TargetEditor,emptyTarget} from "./TargetEditor";
const names = {
    admin: "策略管理员",
    gm: "经理",
    manager: "销售总监",
    lead: "组长",
    member: "普通员工",
  },
  people = {
    admin: "Admin",
    gm: "大刘总",
    manager: "王四通",
    lead: "李大炮",
    member: "张小小",
  },
  today = () => new Date().toISOString().slice(0, 10);
let session = null;
async function api(path, method = "GET", body?, rev?) {
  const url =
    "/api/v1" +
    (path.startsWith("!")
      ? path.slice(1)
      : "/tenants/" + session.tenantId + path);
  let r = await fetch(url, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(method === "POST" ? { "Idempotency-Key": crypto.randomUUID() } : {}),
      ...(session ? { "X-CSRF-Token": session.csrfToken } : {}),
      ...(rev ? { "If-Match": `"${rev}"` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let j = await r.json();
  if (!r.ok) {
    if (r.status === 401 && session) {
      session = null;
      window.dispatchEvent(new Event("expired"));
    }
    throw Error(j.msg);
  }
  return j.data;
}
async function list(p) {
  let q = p.includes("?") ? "&" : "?",
    r = await api(p + q + "pageSize=100"),
    items = r.items;
  for (let i = 2; items.length < r.total; i++) {
    let n = await api(p + q + "pageSize=100&pageNum=" + i);
    if (!n.items.length) break;
    items.push(...n.items);
  }
  return items;
}
const field = (key, label, type = "text", opts?, optional = false) => ({
    key,
    label,
    type,
    opts,
    optional,
  }),
  select = (key, label, opts) => field(key, label, "select", opts),
  opt = (arr, k = "name") => arr.map((x) => [x.id, x[k]]),
  btn = (t, fn, cls = "") => (
    <button className={cls} onClick={fn}>
      {t}
    </button>
  );
function Form({ f, close, done }) {
  let [v, set] = useState(f.values || {}),
    [error, E] = useState(""),
    [saving, S] = useState(false);
  return (
    <div className="veil">
      <section role="dialog" aria-label={f.title}>
        <header>
          <h2>{f.title}</h2>
          {btn("关闭", close)}
        </header>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            S(true);
            E("");
            try {
              await f.save(v);
              await done();
            } catch (ex) {
              E(ex.message);
            } finally {
              S(false);
            }
          }}
        >
          {f.fields.map((x) => x.type==="targets"?<TargetEditor key={x.key} choices={x.opts} value={v.targets} change={targets=>set({...v,targets})}/>:(
            <label key={x.key}>
              {x.label}
              {x.type === "select" ? (
                <select
                  required={!x.optional}
                  value={v[x.key] ?? ""}
                  onChange={(e) => set({ ...v, [x.key]: e.target.value })}
                >
                  <option value="">请选择</option>
                  {x.opts.map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
              ) : x.type === "textarea" ? (
                <textarea
                  rows={3}
                  required={!x.optional}
                  value={v[x.key] ?? ""}
                  onChange={(e) => set({ ...v, [x.key]: e.target.value })}
                />
              ) : x.type === "checkbox" ? (
                <input
                  type="checkbox"
                  checked={!!v[x.key]}
                  onChange={(e) => set({ ...v, [x.key]: e.target.checked })}
                />
              ) : (
                <input
                  type={x.type}
                  required={!x.optional}
                  value={v[x.key] ?? ""}
                  onChange={(e) => set({ ...v, [x.key]: e.target.value })}
                />
              )}
            </label>
          ))}
          {error && <p role="alert">{error}</p>}
          <footer>
            <button type="button" onClick={close}>
              取消
            </button>
            <button className="primary" disabled={saving}>
              {saving ? "保存中…" : "保存"}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
function Login({ on }) {
  let [email, U] = useState("admin@hengce.test"),
    [pw, P] = useState(""),
    [error, E] = useState(""),
    [busy, B] = useState(false);
  return (
    <main className="login">
      <div className="loginCard">
        <small>衡策 / 战略经营</small>
        <h1>登录工作台</h1>
        <p>衡策测试租户</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            B(true);
            try {
              session = await api("!/sessions", "POST", {
                tenantSlug: "hengce-test",
                email,
                password: pw,
              });
              on(session);
            } catch (x) {
              E(x.message);
            } finally {
              B(false);
            }
          }}
        >
          <label>
            登录账号
            <input
              type="email"
              required
              value={email}
              onChange={(e) => U(e.target.value)}
            />
          </label>
          <label>
            密码
            <input
              type="password"
              autoComplete="current-password"
              required
              value={pw}
              onChange={(e) => P(e.target.value)}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>
            登录
          </button>
        </form>
        <details>
          <summary>测试账号</summary>
          {Object.keys(people).map((r) => (
            <button key={r} onClick={() => U(r + "@hengce.test")}>
              {people[r]} · {names[r]}
            </button>
          ))}
        </details>
      </div>
    </main>
  );
}
function Workspace({ s, logout }) {
  let [page, N] = useState("目标进展"),
    [d, D] = useState(null),
    [f, F] = useState(null),
    [detail, V] = useState(null),
    [err, E] = useState(""),
    [note, T] = useState(""),
    [tab, A] = useState("战略模型");
  let role = s.role,
    admin = role === "admin",
    manager = ["gm", "admin"].includes(role);
  let pages = [
    "目标进展",
    "目标与计划",
    "指标",
    "对齐",
    "团队",
    ...(admin || role === "manager" ? ["平台管理"] : []),
  ];
  async function load() {
    let [
      maps,
      org,
      metrics,
      progress,
      sops,
      peopleList,
      owners,
      pubs,
      align,
      workspace,
      roles,
      audit,
      context,
    ] = await Promise.all([
      list("/strategyMaps"),
      list("/orgUnits"),
      list("/metrics"),
      list("/goalProgress"),
      list("/sops"),
      admin || role === "manager" ? list("/users") : [],
      manager ? list("/users?purpose=ownerPicker") : [],
      list("/strategyMaps/company/versions"),
      api("/strategyMaps/company/alignments"),
      admin ? api("") : null,
      admin ? list("/roles") : [],
      admin ? list("/auditEvents") : [],
      api("!/workspaceContext"),
    ]);
    let map = maps[0];
    D({
      context,
      map,
      org,
      metrics,
      progress,
      sops,
      users: peopleList,
      owners,
      pubs,
      align,
      workspace,
      roles,
      audit,
    });
  }
  useEffect(() => {
    if (!s.mustChangePassword) load().catch((x) => E(x.message));
  }, []);
  const safe = (fn) => async () => {
      try {
        E("");
        await fn();
      } catch (x) {
        E(x.message);
      }
    },
    go = (p) => {
      N(p);
      A(p === "平台管理" && !admin ? "成员" : "战略模型");
      V(null);
      E("");
      T("");
    };
  function form(title, fields, values, save) {
    F({ title, fields, values, save });
    T("");
  }
  function password() {
    form(
      "修改密码",
      [
        field("currentPassword", "当前密码", "password"),
        field("newPassword", "新密码（至少 12 位）", "password"),
      ],
      {},
      async (v) => {
        await api("!/sessions/current/password", "PUT", v);
        logout();
      },
    );
  }
  if (s.mustChangePassword)
    return (
      <main className="login">
        <div className="loginCard">
          <h1>首次登录，请修改密码</h1>
          {btn("修改密码", password, "primary")}
          {f && <Form f={f} close={() => F(null)} done={logout} />}
        </div>
      </main>
    );
  if (!d)
    return (
      <main>
        <h1>衡策工作台</h1>
        <p>{err || "正在读取工作区…"}</p>
        {btn("重新加载", safe(load))}
        {btn(
          "退出",
          safe(async () => {
            await api("!/sessions/current", "DELETE");
            logout();
          }),
        )}
      </main>
    );
  const orgName = (k) => d.org.find((o) => o.id === k)?.name || "上级团队",
    person = (k) =>
      d.owners.concat(d.users).find((u) => u.id === k)?.displayName ||
      people[k] ||
      "成员",
    goals = d.map.areas.flatMap((a) => a.goals),
    orgs = opt(d.org),
    owners = opt(d.owners, "displayName"),
    allRoles = Object.entries(names),
    gopts = goals.map((g) => [g.id, g.definition.name]);
  async function tacticForm(g, t?) {
    let candidates = await Promise.all(
      d.sops
        .filter((i) => i.status === "active")
        .map((i) => api("/sops/" + i.id)),
    );
    let options = [
      ["none", "不绑定 SOP"],
      ...candidates.map((i) => [
        i.currentVersion.id,
        `${i.name} · V${i.currentVersion.versionNo}`,
      ]),
    ];
    if (t?.sopVersionId && !options.some((i) => i[0] === t.sopVersionId))
      options.push([t.sopVersionId, `${t.sopName} · 已钉 V${t.sopVersionNo}`]);
    form(
      t ? "编辑行动计划" : "创建行动计划",
      [
        field("name", "计划名称"),
        select("orgId", "所属团队", orgs),
        select("ownerUserId", "责任人", owners),
        select("sopVersionId", "SOP 版本", options),
        field("restricted", "敏感计划", "checkbox"),
      ],
      {
        orgId: s.orgId,
        ownerUserId: s.userId,
        ...t,
        sopVersionId: t?.sopVersionId || "none",
      },
      (v) =>
        api(
          t ? "/tacticalPlans/" + t.id : "/goals/" + g.id + "/tacticalPlans",
          t ? "PUT" : "POST",
          {
            name: v.name,
            orgId: v.orgId,
            ownerUserId: v.ownerUserId,
            restricted: !!v.restricted,
            ...(v.sopVersionId === "none"
              ? {}
              : { sopVersionId: v.sopVersionId }),
          },
          t?.revision,
        ),
    );
  }
  function area(a?) {
    form(
      a ? "编辑领域" : "创建领域",
      [field("name", "领域名称")],
      { name: a?.name || "" },
      (v) =>
        api(
          a ? "/areas/" + a.id : "/strategyMaps/company/areas",
          a ? "PUT" : "POST",
          v,
          a?.revision,
        ),
    );
  }
  function goalForm(a, g?) {
    let old = g?.definition,
      year = today().slice(0, 4);
    form(
      g ? "编辑目标" : "创建目标",
      [
        field("name", "目标名称"),
        field("description", "目标说明", "textarea"),
        select("orgId", "所属团队", orgs),
        select("ownerUserId", "责任人", owners),
        select("responsibleRole", "责任岗位", allRoles),
        field("periodStart", "开始日期", "date"),
        field("periodEnd", "截止日期", "date"),
        field('targets','衡量指标','targets',[...new Map([...d.context.metricVersions,...d.metrics.map(m=>({...m.definition,versionId:m.versionId,versionNo:m.versionNo}))].map(m=>[m.versionId,m])).values()]),
      ],
      {
        orgId: s.orgId,
        ownerUserId: s.userId,
        responsibleRole: "gm",
        periodStart: year + "-01-01",
        periodEnd: year + "-12-31",
        ...old,
        targets:old?.targets.length?old.targets:[emptyTarget()],
      },
      (v) => {
        return api(
          g ? "/goals/" + g.id : "/areas/" + a.id + "/goals",
          g ? "PUT" : "POST",
          {
            ...v,targets:v.targets.filter(t=>t.metricVersionId!=='none'),
          },
          g?.revision,
        );
      },
    );
  }
  function orgForm(o?) {
    form(
      o ? "编辑团队" : "创建团队",
      [
        field("name", "团队名称"),
        select(
          "parentId",
          "上级团队",
          orgs.filter(([k]) => k !== o?.id),
        ),
      ],
      { name: o?.name || "", parentId: o?.parentId || s.orgId },
      (v) =>
        api(
          o ? "/orgUnits/" + o.id : "/orgUnits",
          o ? "PUT" : "POST",
          v,
          o?.revision,
        ),
    );
  }
  function memberForm(u?) {
    form(
      u ? "编辑成员" : "添加成员",
      [
        field("displayName", "姓名"),
        field("email", "邮箱", "email"),
        select("orgId", "所属团队", orgs),
        select(
          "role",
          "固定角色",
          allRoles.filter(([k]) => k !== "admin"),
        ),
        u
          ? select("status", "账号状态", [
              ["active", "启用"],
              ["disabled", "停用"],
            ])
          : field("temporaryPassword", "初始密码（至少 12 位）", "password"),
      ],
      u
        ? {
            displayName: u.displayName,
            email: u.email,
            orgId: u.orgId,
            role: u.role,
            status: u.status,
          }
        : { orgId: s.orgId, role: "member" },
      (v) =>
        api(
          u ? "/users/" + u.id : "/users",
          u ? "PUT" : "POST",
          v,
          u?.revision,
        ),
    );
  }
  function metricForm(m?) {
    form(
      m ? "编辑指标口径" : "创建指标",
      [
        ...(!m ? [field("code", "指标编码")] : []),
        field("name", "指标名称"),
        field("definition", "计算口径", "textarea"),
        field("unit", "单位"),
        select("direction", "达标方向", [
          ["up", "越高越好"],
          ["down", "越低越好"],
          ["range", "区间达标"],
          ["milestone", "里程碑"],
        ]),
        field("cadence", "统计周期"),
        field("freshnessHours", "有效小时数", "number"),
      ],
      m?.definition || {
        unit: "%",
        direction: "up",
        cadence: "月度",
        freshnessHours: 168,
      },
      (v) => {
        let { code, ...definition } = v;
        definition.freshnessHours = +definition.freshnessHours;
        return api(
          m ? "/metrics/" + m.id : "/metrics",
          m ? "PUT" : "POST",
          m ? definition : { code, definition },
          m?.revision,
        );
      },
    );
  }
  function observation(g, old?) {
    let opts = g.definition.targets.map((t) => [
      t.metricVersionId,
      d.context.metricVersions.find((m) => m.versionId === t.metricVersionId)?.name || "已绑定口径",
    ]);
    form(
      old ? "更正观测" : "填报指标",
      [
        select("metricVersionId", "指标口径", opts),
        field("period", "业务周期"),
        field("value", "观测值"),
        field("evidenceRef", "证据来源", "textarea"),
      ],
      old?.input || {
        metricVersionId: opts[0]?.[0],
        period: today().slice(0, 7),
      },
      (v) =>
        api("/observations", "POST", {
          ...v,
          goalId: g.id,
          observedAt: new Date().toISOString(),
          ...(old ? { supersedesId: old.id } : {}),
        }),
    );
  }
  function review(g) {
    form(
      "记录复盘",
      [
        field("conclusion", "复盘结论", "textarea"),
        field("nextStep", "下一步", "textarea"),
      ],
      {},
      (v) =>
        api("/goals/" + g.id + "/reviews", "POST", {
          ...v,
          goalVersionId: g.versionId,
          snapshotId: d.progress.find((p) => p.goalId === g.id)?.snapshot?.id,
        }),
    );
  }
  async function showGoal(g) {
    let [obs, reviews, snaps] = await Promise.all(
      ["observations", "reviews", "snapshots"].map((k) =>
        list("/goals/" + g.id + "/" + k),
      ),
    );
    V({
      title: g.definition.name,
      body: (
        <>
          <p>{g.definition.description}</p>
          <h3>历史观测与证据</h3>
          {obs.map((o) => (
            <article key={o.id}>
              <strong>
                {o.input.value} · {o.input.period}
              </strong>
              <p>{o.input.evidenceRef}</p>
              <small>{o.input.observedAt}</small>
              {canWrite(g) && btn("更正", () => observation(g, o))}
            </article>
          ))}
          <h3>经营复盘</h3>
          {reviews.length ? (
            reviews.map((r) => (
              <article key={r.id}>
                {r.input.conclusion}
                <p>下一步：{r.input.nextStep}</p>
              </article>
            ))
          ) : (
            <p>暂无复盘记录</p>
          )}
          <h3>计算快照</h3>
          {snaps.map((z) => (
            <p key={z.id}>
              {z.asOf} · {z.ruleVersion} · {z.status}
            </p>
          ))}
        </>
      ),
    });
  }
  function canWrite(g) {
    if (s.role === "member") return g.definition.ownerUserId === s.userId;
    return (
      admin ||
      g.definition.ownerUserId === s.userId ||
      d.org.some((o) => o.id === g.definition.orgId)
    );
  }
  function sopForm(x?, meta = false) {
    const ver = x?.currentVersion,
      fields = [
        field("name", "SOP 名称"),
        field("category", "分类"),
        field("description", "说明", "textarea"),
        select("ownerUserId", "维护人", owners),
      ];
    form(
      meta ? "编辑 SOP 信息" : x ? "发布 SOP 新版本" : "创建 SOP",
      meta
        ? fields
        : [
            ...(!x ? [field("code", "SOP 编码"), ...fields] : []),
            field("changeSummary", "版本说明"),
            field("steps", "执行步骤（每行一步）", "textarea"),
            field("criteria", "验收条件（每行一条）", "textarea", null, true),
          ],
      {
        name: x?.name,
        category: x?.category || "经营管理",
        description: x?.description,
        ownerUserId: x?.ownerUserId || s.userId,
        changeSummary: x ? "更新步骤" : "首版",
        steps: ver?.steps.map((z) => z.name).join("\n") || "",
        criteria: ver?.criteria.map((z) => z.description).join("\n") || "",
      },
      (v) => {
        let { name, category, description, ownerUserId, code } = v,
          base = { name, category, description, ownerUserId };
        if (meta) return api("/sops/" + x.id, "PUT", base, x.revision);
        let version = {
          changeSummary: v.changeSummary,
          executionMode: "human_led",
          approvalMode: "none",
          evidenceRequiredDefault: false,
          steps: v.steps
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean)
            .map((name) => ({
              name,
              description: name,
              stepType: "human_task",
              executorType: "human",
              approvalGate: false,
              evidenceRequired: false,
            })),
          criteria: v.criteria
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean)
            .map((description) => ({
              description,
              criterionType: "manual",
              mandatory: true,
              evidenceRequired: false,
            })),
        };
        return api(
          x ? "/sops/" + x.id + "/versions" : "/sops",
          "POST",
          x ? version : { ...base, code, version },
        );
      },
    );
  }
  async function showSop(i, vid?) {
    let x = await api("/sops/" + i.id),
      versions = await list("/sops/" + i.id + "/versions"),
      v = vid
        ? await api("/sops/" + i.id + "/versions/" + vid)
        : x.currentVersion;
    V({
      title: x.name,
      body: (
        <>
          <p>
            {x.description} · {x.category}
          </p>
          <h3>
            版本 {v.versionNo} · {v.changeSummary}
          </h3>
          <ol>
            {v.steps.map((z) => (
              <li key={z.stepNo}>{z.name}</li>
            ))}
          </ol>
          <h3>验收条件</h3>
          {v.criteria.map((z) => (
            <p key={z.criterionNo}>{z.description}</p>
          ))}
          <h3>版本历史</h3>
          {versions.map((z) =>
            btn(
              "V" + z.versionNo,
              safe(() => showSop(i, z.id)),
            ),
          )}
          {manager && x.status === "active" && (
            <footer>
              {btn("编辑信息", () => sopForm(x, true))}
              {btn("发布新版本", () => sopForm(x))}
              {btn("归档", () =>
                form("归档 SOP", [], {}, () =>
                  api(
                    "/sops/" + x.id + "/archive",
                    "POST",
                    undefined,
                    x.revision,
                  ),
                ),
              )}
            </footer>
          )}
        </>
      ),
    });
  }
  function structure() {
    return (
      <>
        <div className="bar">
          <div>
            <small>战略模型</small>
            <h2>公司战略规划</h2>
          </div>
          {admin && btn("创建领域", () => area(), "primary")}
        </div>
        {d.map.areas.map((a) => (
          <section className="panel" key={a.id}>
            <div className="bar">
              <h3>{a.name}</h3>
              {admin && (
                <div>
                  {btn("编辑领域", () => area(a))}
                  {btn("创建目标", () => goalForm(a))}
                </div>
              )}
            </div>
            {a.goals.map((g) => (
              <article key={g.id}>
                <div className="bar">
                  <div>
                    <b>{g.definition.name}</b>
                    <p>
                      {orgName(g.definition.orgId)} ·{" "}
                      {person(g.definition.ownerUserId)}
                    </p>
                  </div>
                  <div>
                    {btn(
                      "查看目标",
                      safe(() => showGoal(g)),
                    )}
                    {admin && btn("编辑目标", () => goalForm(a, g))}
                    {manager &&
                      canWrite(g) &&
                      btn(
                        "创建行动计划",
                        safe(() => tacticForm(g)),
                      )}
                  </div>
                </div>
                {g.tactics.map((t) => (
                  <div className="tactic" key={t.id}>
                    <div>
                      <small>行动计划{t.restricted ? " · 敏感" : ""}</small>
                      <br />
                      {t.name}{" "}
                      <small>
                        {person(t.ownerUserId)}{" "}
                        {t.sopName && `· ${t.sopName} V${t.sopVersionNo}`}
                      </small>
                    </div>
                    {t.access === "manage" ? (
                      btn(
                        "编辑计划",
                        safe(() => tacticForm(g, t)),
                      )
                    ) : (
                      <small>只读</small>
                    )}
                  </div>
                ))}
              </article>
            ))}
          </section>
        ))}
      </>
    );
  }
  function progress() {
    let ps = d.progress;
    return (
      <>
        <div className="stats">
          {[
            ["可见目标", ps.length],
            ["已达标", ps.filter((p) => p.snapshot?.status === "met").length],
            ["待达标", ps.filter((p) => p.snapshot?.status === "unmet").length],
          ].map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
        {goals.map((g) => {
          let z = ps.find((r) => r.goalId === g.id)?.snapshot;
          return (
            <section className="panel" key={g.id}>
              <div className="bar">
                <h3>{g.definition.name}</h3>
                <mark>
                  {{ met: "已达标", unmet: "待达标", unknown: "待确认" }[
                    z?.status
                  ] || "待填报"}
                </mark>
              </div>
              <p>
                {orgName(g.definition.orgId)} ·{" "}
                {person(g.definition.ownerUserId)} ｜ {g.definition.periodStart}{" "}
                至 {g.definition.periodEnd}
              </p>
              {g.definition.targets.map((t) => {
                let m = d.context.metricVersions.find(
                    (m) => m.versionId === t.metricVersionId,
                  ),
                  val = z?.measures.find(
                    (s) => s.metricVersionId === t.metricVersionId,
                  );
                return (
                  <div className="measure" key={t.metricVersionId}>
                    <strong>
                      {val?.value ?? "—"} {val?.unit || m?.unit}
                    </strong>
                    <span>
                      {m?.name || "历史口径"} · V{m?.versionNo} · 目标{" "}
                      {t.target ?? `${t.lower}–${t.upper}`}
                      <br />
                      {m?.definition} · {m?.cadence} ·
                      手工填报 ·{" "}
                      {{ fresh: "有效", stale: "已过期", missing: "待填报" }[
                        val?.freshness
                      ] || "待填报"}
                      <br />
                      证据：{val?.evidenceRef || "暂无"}
                    </span>
                  </div>
                );
              })}
              <footer>
                {btn(
                  "查看详情",
                  safe(() => showGoal(g)),
                )}
                {canWrite(g) &&
                  g.definition.targets.length > 0 &&
                  btn("填报指标", () => observation(g))}
                {canWrite(g) &&
                  role !== "member" &&
                  btn("记录复盘", () => review(g))}
              </footer>
            </section>
          );
        })}
      </>
    );
  }
  function tabbar(ts) {
    return (
      <div className="tabs">
        {ts.map((t) => (
          <button
            key={t}
            className={tab === t ? "active" : ""}
            onClick={() => {
              A(t);
              V(null);
            }}
          >
            {t}
          </button>
        ))}
      </div>
    );
  }
  function teams() {
    return (
      <>
        <div className="bar">
          <h2>组织目录</h2>
          {manager && btn("创建团队", () => orgForm(), "primary")}
        </div>
        {d.org.map((o) => (
          <article className="panel bar" key={o.id}>
            <div>
              <b>{o.name}</b>
              <p>
                {o.parentId ? "上级：" + orgName(o.parentId) : "公司根组织"} ·{" "}
                {o.memberCount} 名成员
              </p>
            </div>
            {admin && o.parentId && btn("编辑团队", () => orgForm(o))}
          </article>
        ))}
      </>
    );
  }
  let body =
    page === "目标进展" ? (
      progress()
    ) : page === "团队" ? (
      teams()
    ) : page === "指标" ? (
      <>
        <div className="bar">
          <h2>指标目录</h2>
          {admin && btn("创建指标", () => metricForm(), "primary")}
        </div>
        {d.metrics.map((m) => (
          <article className="panel" key={m.id}>
            <small>
              {m.code} / V{m.versionNo}
            </small>
            <h3>{m.definition.name}</h3>
            <p>
              {m.definition.definition} · {m.definition.unit} ·{" "}
              {m.definition.cadence} · 有效 {m.definition.freshnessHours} 小时
            </p>
            {admin && btn("编辑口径", () => metricForm(m))}
          </article>
        ))}
      </>
    ) : page === "对齐" ? (
      <>
        <h2>目标支撑关系</h2>
        {admin &&
          btn("新增对齐", () =>
            form(
              "新增对齐",
              [
                select("fromGoalId", "支撑目标", gopts),
                select("toGoalId", "被支撑目标", gopts),
              ],
              {},
              (v) => api("/strategyMaps/company/alignments", "POST", v),
            ),
          )}
        <div className="panel">
          {d.align.goals.map((x) => (
            <p key={x.id}>
              {x.name} · {x.orgName}
            </p>
          ))}
        </div>
        {d.align.links.map((l) => (
          <article key={l.id}>
            {d.align.goals.find((g) => g.id === l.fromGoalId)?.name} →{" "}
            {d.align.goals.find((g) => g.id === l.toGoalId)?.name}{" "}
            {admin &&
              btn("移除对齐", () =>
                form("移除对齐", [], {}, () =>
                  api(
                    "/alignments/" + l.id,
                    "DELETE",
                    undefined,
                    d.map.revision,
                  ),
                ),
              )}
          </article>
        ))}
      </>
    ) : page === "目标与计划" ? (
      <>
        {tabbar(["战略模型", "SOP 库", "发布历史"])}
        {tab === "战略模型" ? (
          structure()
        ) : tab === "SOP 库" ? (
          <>
            <div className="bar">
              <h2>标准作业方法</h2>
              {manager && btn("创建 SOP", () => sopForm(), "primary")}
            </div>
            {d.sops.length === 0 && (
              <p>尚无 SOP，可先创建方法，再在行动计划中绑定版本。</p>
            )}
            {d.sops.map((x) => (
              <article key={x.id} className="panel bar">
                <b>
                  {x.name} · V{x.currentVersionNo}
                </b>
                <span>
                  {x.status === "active" ? "可用" : "归档"} · {x.stepCount} 步
                </span>
                {btn(
                  "查看 SOP",
                  safe(() => showSop(x)),
                )}
              </article>
            ))}
          </>
        ) : (
          <>
            <h2>战略规划发布历史</h2>
            {admin &&
              btn("发布战略规划", () =>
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
              )}
            {d.pubs.map((v) => (
              <article key={v.id} className="panel bar">
                <b>战略规划 V{v.versionNo}</b>
                <span>{v.publishedAt}</span>
                {btn(
                  "回放",
                  safe(async () => {
                    let r = await api("/strategyMaps/company/versions/" + v.id);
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
                                  {t.name} · {person(t.ownerUserId)} {t.sopName}
                                </p>
                              ))}
                            </div>
                          ))}
                        </article>
                      )),
                    });
                  }),
                )}
              </article>
            ))}
          </>
        )}
      </>
    ) : (
      <>
        {tabbar(
          admin
            ? ["战略模型", "成员", "角色权限", "组织结构", "工作区", "操作记录"]
            : ["成员"],
        )}
        {tab === "战略模型" ? (
          structure()
        ) : tab === "组织结构" ? (
          teams()
        ) : tab === "成员" ? (
          <>
            <div className="bar">
              <h2>成员目录</h2>
              {admin && btn("添加成员", () => memberForm(), "primary")}
            </div>
            {d.users.map((u) => (
              <article key={u.id} className="panel bar">
                <div>
                  <b>{u.displayName}</b>
                  <p>
                    {u.email} · {names[u.role]} · {orgName(u.orgId)} ·{" "}
                    {u.status === "active" ? "启用" : "停用"}
                  </p>
                </div>
                {u.id === "admin" ? (
                  <mark>固定账号</mark>
                ) : (
                  admin && btn("编辑成员", () => memberForm(u))
                )}
              </article>
            ))}
          </>
        ) : tab === "角色权限" ? (
          d.roles.map((r) => (
            <article key={r.code} className="panel">
              <h3>{r.label}</h3>
              <p>{r.permissions.join(" · ")}</p>
            </article>
          ))
        ) : tab === "工作区" ? (
          <section className="panel">
            <h2>{d.workspace.name}</h2>
            <p>
              {d.workspace.timezone} · {d.workspace.updateCadence}更新 ·
              财年起始月 {d.workspace.fiscalStartMonth}
            </p>
            <p>{d.workspace.reviewTemplate}</p>
            {btn("编辑工作区", () =>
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
            )}
          </section>
        ) : (
          d.audit.map((x) => (
            <article key={x.id}>
              {x.operation} · {x.createdAt}
            </article>
          ))
        )}
      </>
    );
  return (
    <div className="shell">
      <aside>
        <div className="brand">
          衡策<small>战略经营工作台</small>
        </div>
        <nav>
          {pages.map((x) => (
            <button
              key={x}
              className={x === page ? "sel" : ""}
              onClick={() => go(x)}
            >
              {x}
            </button>
          ))}
        </nav>
      </aside>
      <main>
        <header>
          <small>{d.context.tenantName} / {page}</small>
          <div>
            {d.context.displayName} · {names[role]}{" "}
            {btn("改密", password)}
            {btn(
              "退出",
              safe(async () => {
                await api("!/sessions/current", "DELETE");
                logout();
              }),
            )}
          </div>
        </header>
        <h1>{page}</h1>
        {err && <p role="alert">{err}</p>}
        {note && <p role="status">{note}</p>}
        {body}
      </main>
      {detail && !f && (
        <div className="veil">
          <section role="dialog" aria-label={detail.title}>
            <header>
              <h2>{detail.title}</h2>
              {btn("关闭", () => V(null))}
            </header>
            {detail.body}
          </section>
        </div>
      )}
      {f && (
        <Form
          f={f}
          close={() => F(null)}
          done={async () => {
            F(null);
            V(null);
            T("已保存");
            await load();
          }}
        />
      )}
    </div>
  );
}
function App() {
  let [s, S] = useState(null),
    [ready, R] = useState(false);
  useEffect(() => {
    let expire = () => S(null);
    addEventListener("expired", expire);
    fetch("/bootstrap-session")
      .then((r) => r.json())
      .then((v) => {
        session = v.session;
        S(session);
      })
      .catch(() => {})
      .finally(() => R(true));
    return () => removeEventListener("expired", expire);
  }, []);
  return ready ? (
    s ? (
      <Workspace
        s={s}
        logout={() => {
          session = null;
          S(null);
        }}
      />
    ) : (
      <Login on={S} />
    )
  ) : (
    <p>正在打开工作台…</p>
  );
}
createRoot(document.getElementById("root")).render(<App />);
