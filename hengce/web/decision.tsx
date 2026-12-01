import { menus } from "../shared/menu-routes";
import {CalcFields} from "./CalculatedMetric";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {Icon,Logo} from "./DecisionBoard";
import {TargetEditor,emptyTarget,savedTargets} from "./TargetEditor";
import {MetricGoalLinks} from "./MetricGoalLinks";
import {MetricDetail,aggregationLabels} from "./MetricDetail";
import {PlanDrawer} from "./StrategyCanvas";
import {periodAt,localDate} from "../api/metric-period";
import {GoalMeasures, shownMeasures} from "./GoalMeasures";
import {calculationDefinition,migrateLocalCalculations} from "./persist-calculation";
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
  today = () => new Date().toISOString().slice(0, 10),
  when = (s) => {
    let d = new Date(s);
    return isNaN(+d) ? s : d.toLocaleString("zh-CN", { hour12: false });
  };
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
    <button type="button" className={cls} onClick={fn}>
      {t}
    </button>
  );
function CatalogHead({ kicker, title, count, action }) {
  return (
    <div className="catalog-head">
      <div>
        <small className="catalog-kicker">{kicker}</small>
        <h2>
          {title}
          {typeof count === "number" && (
            <span className="catalog-count">{count}</span>
          )}
        </h2>
      </div>
      {action}
    </div>
  );
}
function Form({ f, close, done, embedded=false }) {
  let [v, set] = useState(f.values || {}),
    [error, E] = useState(""),
    [saving, S] = useState(false);
  const content = <>
        <header>
          <h2>{f.title}</h2>
          {btn("关闭", close)}
        </header>
        {f.description && <p>{f.description}</p>}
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
          {f.calculation && <label>指标类型<select value={v.type} onChange={e=>set({...v,type:e.target.value})}><option value="manual">手动</option><option value="calculated">计算</option></select></label>}
          {f.calculation && v.type==="calculated"?<CalcFields metrics={f.calculation} api={api} v={v} set={set}/>:f.fields.filter(x=>!f.calculation||x.key!=="type").map((x) => x.type==="targets"?<TargetEditor key={x.key} choices={x.opts} observations={x.observations} value={v.targets} change={targets=>set({...v,targets})}/>:(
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
                  min={x.min} max={x.max}
                  step={x.type === "datetime-local" ? "1" : undefined}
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
    </>;
  return embedded ? <section className="drawer-form">{content}</section> :
    <div className="veil"><section role="dialog" aria-label={f.title}>{content}</section></div>;
}
function Login({ on }) {
  let [email, U] = useState("admin@hengce.test"),
    [pw, P] = useState(""),
    [error, E] = useState(""),
    [busy, B] = useState(false);
  return (
    <main className="login">
      <div className="loginCard">
        <div className="wordmark"><Logo/>衡策<small>战略经营工作台</small></div>
        <h1>登录经营工作台</h1>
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
function Workspace({ s, logout, page, Page }) {
  const calcKey=`hengce:metric-displays:${s.tenantId}:${s.userId}`;
  const [formulas,setFormulas]=useState(()=>{try{const v=JSON.parse(localStorage.getItem(calcKey)||"[]");return Array.isArray(v)?v:[]}catch{return []}});
  const [viewMode,setViewMode]=useState("list"),[selection,choose]=useState(null);
  let [d, D] = useState(null),
    [f, F] = useState(null),
    [detail, V] = useState(null),
    [err, E] = useState(""),
    [note, T] = useState(""),
    [tab, A] = useState(page==="平台管理" && s.role!=="admin"?"成员":"战略模型");
  let role = s.role,
    admin = role === "admin",
    manager = ["gm", "admin"].includes(role);
  const pages=menus.filter(m=>m.key!=="平台管理"||admin||role==="manager");
  const allowed=pages.some(m=>m.key===page);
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
    if (admin && localStorage.getItem(calcKey) && localStorage.getItem(calcKey)!=="[]") {
      const migrated=await migrateLocalCalculations(calcKey,metrics,api,list,s.userId);
      metrics=migrated.metrics;
      try { const local=JSON.parse(localStorage.getItem(calcKey)||"[]");setFormulas(Array.isArray(local)?local:[]); } catch { setFormulas([]); }
      if (migrated.error) E(migrated.error);
      [progress,context]=await Promise.all([list("/goalProgress"),api("!/workspaceContext")]);
    }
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
    if (!allowed) { location.replace("/"); return; }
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
    go = p => { const route=pages.find(m=>m.key===p); if(route)location.assign(route.path); };
  function form(title, fields, values, save, description?, calculation?) {
    F({ title, fields, values, save, description, calculation });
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
  const versions = new Map([
    ...d.context.metricVersions,
    ...d.metrics.map(m=>({...m.definition,metricId:m.id,versionId:m.versionId,versionNo:m.versionNo,canWrite:m.canWrite})),
  ].map(m=>[m.versionId,m] as const));
  const choicesFor = (g) => [...versions.values()].filter(m =>
    d.metrics.some(x=>x.versionId===m.versionId) ||
    g?.definition.targets.some(t=>t.metricVersionId===m.versionId));
  const relatedGoals = (metric) => goals.map(goal => ({
    goal, bindings: goal.definition.targets.map(target=>({target,metric:versions.get(target.metricVersionId)}))
      .filter(row=>row.metric?.metricId===metric.id),
  })).filter(row=>row.bindings.length);
  function manageBindings(g, add?) {
    const current = g.definition.targets;
    const targets = add ? [...current,{...emptyTarget(),metricVersionId:add.versionId,
      ...(add.definition.direction==="down"?{baseline:"100",target:"90"}:{}),
      ...(add.definition.direction==="milestone"?{target:"1"}:{})}] : current;
    form(`关联指标 · ${g.definition.name}`, [targetField(g)],
      {targets:targets.length?targets:[emptyTarget()]}, v=>
        api("/goals/"+g.id,"PUT",{...g.definition,targets:savedTargets(v.targets,versions)},g.revision));
  }
  function targetField(g?) {
    return {...field("targets","衡量指标","targets",choicesFor(g)),
      observations:shownMeasures(d.progress.find(p=>p.goalId===g?.id))};
  }
  function showMetricLinks(m) {
    const links = relatedGoals(m), linked = new Set(links.map(x=>x.goal.id));
    V({title:`关联目标 · ${m.definition.name}`,body:<MetricGoalLinks key={m.id}
      links={links} available={goals.filter(g=>!linked.has(g.id))} admin={admin}
      orgName={orgName} view={g=>safe(()=>showGoal(g))()} edit={(g,add)=>manageBindings(g,add?m:undefined)}/>});
  }
  function showMetric(m) {
    V({ title: `指标详情 · ${m.definition.name}`, body:
      <MetricDetail key={m.id} metric={m} api={api} list={list} observe={metricObservation} timezone={d.context.timezone}
        viewGoal={id=>{ const g=goals.find(g=>g.id===id); if(g) safe(()=>showGoal(g))(); }}/>
    });
  }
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
        {...field("executionPercent","计划执行进度（%）","number",undefined,true),min:0,max:100},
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
            executionPercent: v.executionPercent == null || v.executionPercent === "" ? null : Number(v.executionPercent),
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
        targetField(g),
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
            ...v,targets:savedTargets(v.targets,versions),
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
  async function metricForm(m?,formula?) {
    if(m && !formula) formula=formulas.find(x=>x.baseMetricId===m.id);
    let sources=d.metrics.filter(x=>x.definition.type==="manual" && x.id!==m?.id);
    if (m?.definition.type==="calculated") {
      try {
        const rule=m.definition.calculation;
        const pinned=await Promise.all(rule.sourceVersionIds.map((id,i)=>{
          const current=d.metrics.find(x=>x.versionId===id);
          if(current)return current;
          return api(`/metrics/${rule.sourceMetricIds[i]}?versionId=${encodeURIComponent(id)}`);
        }));
        sources=[...sources.filter(x=>!pinned.some(p=>p.id===x.id)),...pinned];
        formula={name:m.definition.name,fn:rule.fn,a:pinned[0].id,b:pinned[1]?.id||"",window:rule.window,n:rule.periodCount};
      } catch(e) { E(e.message);return; }
    }
    form(
      m?"编辑指标口径":formula?"计算指标配置":"创建指标",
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
        select("sourceType", "来源类型", [["manual", "手动"]]),
        field("sourceName", "来源说明"),
        select("ownerUserId", "指标维护人", owners),
        select("cadence", "统计周期", ["日度","月度","季度","年度"].map(x=>[x,x])),
        select("aggregation", "周期内汇总方式", Object.entries(aggregationLabels)),
        ...(m ? [select("seriesPolicy","历史填报数据",[
          ["auto","自动：仅名称、维护人等变化时沿用"],
          ["new","另建序列：统计对象或业务含义已改变"],
          ["reuse","沿用原序列：确认原始数据含义相同"],
        ])] : []),
        field("freshnessHours", "有效小时数", "number"),
      ],
      formula?{...m?.definition,type:"calculated",name:formula.name,rule:formula,calcId:formula.id,baseMetricId:m?.id}:m?{...m.definition,seriesPolicy:"auto",baseMetricId:m.id}:{
        unit: "%",
        direction: "up",
        cadence: "月度",
        freshnessHours: 168,
        type: "manual",
        sourceType: "manual",
        sourceName: "手工填报",
        aggregation: "latest",
        ownerUserId: s.userId,
      },
      (v) => {
        const storeDisplays=next=>{localStorage.setItem(calcKey,JSON.stringify(next));setFormulas(next)};
        if(v.type==="calculated"){
          const definition=calculationDefinition(v,sources,s.userId);
          return api(m?"/metrics/"+m.id:"/metrics",m?"PUT":"POST",
            m?definition:{code:v.code||`CALC-${v.calcId||crypto.randomUUID()}`,definition},m?.revision)
            .then(result=>{if(v.calcId)storeDisplays(formulas.filter(x=>x.id!==v.calcId));return result});
        }
        let { code, rule, calcId, baseMetricId, calculation, ...definition } = v;
        definition.sourceType="manual";
        definition.freshnessHours = +definition.freshnessHours;
        return api(
          m ? "/metrics/" + m.id : "/metrics",
          m ? "PUT" : "POST",
          m ? definition : { code, definition },
          m?.revision,
        ).then(result=>{if(calcId)storeDisplays(formulas.filter(x=>x.id!==calcId));return result});
      },
      undefined,sources,
    );
  }
  function observation(g, old?) {
    let opts = g.definition.targets.filter(t=>versions.get(t.metricVersionId)?.canWrite).map((t) => [
      t.metricVersionId,
      d.context.metricVersions.find((m) => m.versionId === t.metricVersionId)?.name || "已绑定口径",
    ]);
    if (!opts.length) return;
    form(
      old ? "更正观测" : "填报指标",
      [
        select("metricVersionId", "指标口径", opts),
        field("observedAt", "观测时间", "datetime-local"),
        field("value", "观测值"),
        field("evidenceRef", "证据来源", "textarea"),
      ],
      {
        ...(old?.input || {}),
        metricVersionId: opts[0]?.[0],
        observedAt: localInput(old?.input.observedAt || new Date()),
      },
      (v) => {
        const observedAt = new Date(v.observedAt).toISOString();
        return api("/observations", "POST", {
          metricVersionId: v.metricVersionId, value: v.value, evidenceRef: v.evidenceRef,
          period: periodAt(observedAt, versions.get(v.metricVersionId).cadence, d.context.timezone),
          observedAt,
          ...(old ? { supersedesId: old.id } : {}),
        });
      },
      "填报保留所选口径版本；共享同一数据序列的目标和计算指标同步更新。业务周期按观测时间及工作区时区确定。",
    );
  }
  function localInput(value) {
    const date = new Date(value);
    return new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0,19);
  }
  function metricObservation(m, old?, period?) {
    let date = old?.input.observedAt || new Date();
    if (period) {
      const day = /^\d{4}-Q/.test(period) ? `${period.slice(0,4)}-${String((+period.slice(-1)-1)*3+1).padStart(2,"0")}-01`
        : period.length === 4 ? period+"-01-01" : period.length === 7 ? period+"-01" : period;
      date = new Date(day+"T12:00:00Z");
      const mappedDay = localDate(date, d.context.timezone);
      if (mappedDay !== day) date = new Date(+date + (mappedDay > day ? -1 : 1) * 86400000);
      date = new Date(Math.min(+date, Date.now() - 1000));
    }
    form(old ? "更正观测" : `填报指标 · ${m.definition.name}`,
      [field("observedAt","观测时间","datetime-local"),field("value","观测值"),field("evidenceRef","证据来源","textarea")],
      { ...old?.input, observedAt: localInput(date) },
      v => {
        const observedAt = new Date(v.observedAt).toISOString();
        return api("/observations", "POST", {
          metricVersionId: m.versionId, value: v.value, evidenceRef: v.evidenceRef,
          observedAt, period: periodAt(observedAt,m.definition.cadence,d.context.timezone),
          ...(old ? { supersedesId: old.id } : {}),
        });
      },
      `V${m.versionNo} · ${m.definition.cadence} · ${aggregationLabels[m.definition.aggregation]}。保存后共享此数据序列的目标都会更新；更正会保留原记录。`,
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
          <h3>关联指标</h3>
          <GoalMeasures goal={g} progress={d.progress.find(p=>p.goalId===g.id)} version={id=>versions.get(id)}/>
          {admin && btn("管理关联指标",()=>manageBindings(g),"act")}
          <h3>历史观测与证据</h3>
          {obs.map((o) => (
            <article key={o.id}>
              <strong>
                {o.input.value} · {o.input.period}
              </strong>
              <p>{o.input.evidenceRef}</p>
              <small>{o.input.observedAt}</small>
              {versions.get(o.input.metricVersionId)?.canWrite && !obs.some(x=>x.input.supersedesId===o.id) && btn("更正", () => {
                const m=versions.get(o.input.metricVersionId);
                metricObservation({versionId:m.versionId,versionNo:m.versionNo,definition:m},o);
              })}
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
  function openPlan(g,t?) {E(""); choose({goalId:g.id,planId:t?.id});}
  const selectedGoal=selection&&goals.find(g=>g.id===selection.goalId);
  const selectedPlan=selectedGoal?.tactics.find(t=>t.id===selection.planId);
  const drawerOpen=selectedGoal&&(!selection.planId||selectedPlan);
  const finishForm=async()=>{F(null);V(null);choose(null);T("已保存");await load();};
  return (
    <div className="shell">
      <aside>
        <div className="brand">
          <Logo/><strong>衡策</strong><small className="brand-tag">战略经营</small>
        </div>
        <div className="nav-caption">工作区导航</div><nav>
          {pages.map((x) => (
            <a key={x.key} href={x.path} className={x.key===page?"sel":""} aria-current={x.key===page?"page":undefined}>
              <Icon name={x.key}/>{x.label}
            </a>
          ))}
        </nav>
        <div className="aside-end"><span className="avatar">{d.context.displayName.slice(0,1)}</span><div><strong>{d.context.displayName}</strong><small>{names[role]}</small></div></div>
      </aside>
      <main>
        <header className="topbar">
          <div className="page-title"><h1>{page}</h1><small>{d.context.tenantName}</small></div>
          <div className="account-actions">
            <span className="role-pill">{names[role]}</span>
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
        <div className="content" data-menu={page}>
        {err && <p role="alert">{err}</p>}
        {note && <p role="status">{note}</p>}
        <Page {...{page,s,d,role,admin,manager,names,when,go,api,orgName,person,goals,canWrite,safe,showGoal,
          showMetric,manageBindings,observation,review,formulas,btn,metricForm,metricObservation,relatedGoals,
          showMetricLinks,form,select,gopts,tabbar,tab,sopForm,showSop,field,V,CatalogHead,memberForm,
          orgForm,area,viewMode,setViewMode,openPlan,tacticForm,goalForm}}/>
        </div>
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
      {drawerOpen&&<PlanDrawer mapName={d.map.name} area={d.map.areas.find(a=>a.id===selectedGoal.areaId)}
        key={selectedPlan?.id||selectedGoal.id}
        retire={async published=>{
          const item=selectedPlan||selectedGoal, path=(selectedPlan?"/tacticalPlans/":"/goals/")+item.id;
          await api(path+(published?"/void":""),published?"POST":"DELETE",undefined,item.revision);
          choose(null);T(published?"已作废":"已删除");await load();
        }}
        goal={selectedGoal} plan={selectedPlan} orgName={orgName} person={person} version={id=>versions.get(id)}
        progress={d.progress.find(p=>p.goalId===selectedGoal.id)} error={err}
        edit={selectedPlan?(selectedPlan.access==="manage"?safe(()=>tacticForm(selectedGoal,selectedPlan)):null):admin?()=>goalForm(null,selectedGoal):null}
        close={()=>{choose(null);F(null);E("");}}>
        {f&&<Form f={f} embedded close={()=>F(null)} done={finishForm}/>}
      </PlanDrawer>}
      {f && !drawerOpen && (
        <Form
          f={f}
          close={() => F(null)}
          done={finishForm}
        />
      )}
    </div>
  );
}
function App({page,Page}) {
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
        page={page} Page={Page} s={s}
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
export function mount(page, Page) { createRoot(document.getElementById("root")).render(<App page={page} Page={Page} />); }
