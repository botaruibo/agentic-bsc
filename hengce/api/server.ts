import Fastify from "fastify";
import { menus } from "../shared/menu-routes.ts";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import { verifySync, hashSync } from "@node-rs/argon2";
import { randomBytes } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  db,
  C,
  ctx,
  tid,
  rows,
  by,
  ins,
  upd,
  now,
  must,
  err,
  id,
  sha,
  user,
  tx,
  audit,
  seed,
  provision,
  one,
  all,
  spec,
  root,
  demo,
  roles,
} from "./store.ts";
import { directory, permissions } from "./directory.ts";
import { planning, saveNode } from "./planning.ts";
import { measure, saveMetric, compute, boundCatalog } from "./measurement.ts";
import { sops } from "./sops.ts";
const ajv = new Ajv({ strict: false });
addFormats(ajv);
ajv.addSchema({ ...spec, $id: "contract" });
const app = Fastify({ bodyLimit: 256000 });
const dummy = hashSync(randomBytes(32).toString("hex"));
const attempts = new Map();
seed(() => {
  let m = saveMetric({
    code: "COVER",
    definition: {
      name: "重点客户覆盖率",
      definition: "已完成经营回访的重点客户数 ÷ 名单客户数 × 100",
      unit: "%",
      direction: "up",
      cadence: "月度",
      freshnessHours: 168,
      ownerUserId: "manager",
    },
  });
  saveNode("area", null, { name: "客户经营" }, null, "area-sales");
  let year = new Date().getFullYear();
  for (let [k, n, o, u] of [
    ["g-sales", "提升重点客户覆盖率", "sales", "manager"],
    ["g-team", "改善销售一组客户跟进", "group", "lead"],
    ["g-person", "完成本人客户回访", "group", "member"],
    ["g-ops", "提升运营服务质量", "ops", "gm"],
  ]) {
    const metric = k === "g-sales" ? m : saveMetric({
      code: "COVER_" + u.toUpperCase(),
      definition: { ...m.definition, name: n + "覆盖率", ownerUserId: u },
    });
    saveNode(
      "goal",
      "area-sales",
      {
        name: n,
        description: "按月记录经营进展，保留原始依据。",
        orgId: o,
        ownerUserId: u,
        responsibleRole: u,
        periodStart: `${year}-01-01`,
        periodEnd: `${year}-12-31`,
        targets: [
          {
            metricVersionId: metric.versionId,
            baseline: "0",
            target: "90",
            mandatory: true,
          },
        ],
      },
      null,
      k,
    );
    measure(
      "createObservation",
      {},
      {
        metricVersionId: metric.versionId,
        value: "65",
        period: now().slice(0, 7),
        observedAt: now(),
        evidenceRef: "初始化经营台账 / 月度抽样记录",
      },
    );
  }
  saveNode(
    "tactic",
    "g-sales",
    {
      name: "重点客户经营周计划",
      orgId: "sales",
      ownerUserId: "manager",
      restricted: false,
    },
    null,
    "p-sales",
  );
  saveNode(
    "tactic",
    "g-ops",
    {
      name: "运营预算敏感计划",
      orgId: "ops",
      ownerUserId: "admin",
      restricted: true,
    },
    null,
    "p-secret",
  );
});
const pack = (r, code = "0", msg = "OK") => ({ code, msg, data: r }),
  cookie = "hcSession",
  csrf = (t) => sha("csrf:" + t);
function current(req) {
  let token = /(?:^|;\s*)hcSession=([a-f0-9]{64})(?:;|$)/.exec(
    req.headers.cookie || "",
  )?.[1];
  let s =
    token &&
    one(
      "select s.* from session s join tenant t on t.id=s.tenant_id join app_user u on u.id=s.user_id and u.tenant_id=s.tenant_id where s.token_hash=? and s.revoked_at is null and s.expires_at>? and s.auth_epoch=u.auth_epoch and u.status='active' and t.status='active'",
      sha(token),
      now(),
    );
  must(s, 401, "请登录后继续");
  Object.assign(C(), { tenantId: s.tenant_id, userId: s.user_id });
  let u = user(s.user_id),
    a = by("app_user", u.id),
    ap = rows("appointment", "actor_id=? and valid_to is null", a.actor_id)[0];
  Object.assign(C(), {
    role: u.role,
    orgId: u.orgId,
    actorId: a.actor_id,
    appointmentId: ap.id,
  });
  return {
    tenantId: tid(),
    userId: u.id,
    role: u.role,
    orgId: u.orgId,
    permissions: permissions(u.role),
    csrfToken: csrf(token),
    expiresAt: s.expires_at,
    mustChangePassword: !!a.must_change_password,
  };
}
const cookieOpts =
  "; Path=/; HttpOnly; SameSite=Strict" +
  (process.env.HC_HTTPS === "1" ? "; Secure" : "");
function execute(op, p, b, q, req, reply) {
  if (op === "createTenant") {
    must(
      process.env.HC_PROVISION_KEY &&
        req.headers["x-provisioning-key"] === process.env.HC_PROVISION_KEY,
      403,
      "需要租户开通凭据",
    );
    must(b.initialPassword.length >= 12, 422, "密码至少 12 位");
    C().tenantId = id();
    let result = provision(
      b.slug,
      b.name,
      b.adminEmail,
      b.adminName,
      b.initialPassword,
      b.timezone,
    );
    audit(op, result.tenantId);
    return result;
  }
  if (op === "createSession") {
    let key = req.ip,
      st = attempts.get(key) || { n: 0, t: Date.now() };
    if (Date.now() - st.t > 600000) st = { n: 0, t: Date.now() };
    must(st.n < 30, 429, "尝试过于频繁");
    let u = one(
      "select u.* from tenant t join app_user u on u.tenant_id=t.id where t.slug=? and t.status='active' and u.email_key=? and u.status='active'",
      b.tenantSlug,
      b.email.toLowerCase(),
    );
    if (!verifySync(u?.password_hash || dummy, b.password) || !u) {
      st.n++;
      attempts.set(key, st);
      err(401, "账号或口令不正确");
    }
    attempts.delete(key);
    C().tenantId = u.tenant_id;
    let token = randomBytes(32).toString("hex");
    ins("session", {
      user_id: u.id,
      token_hash: sha(token),
      csrf_hash: sha(csrf(token)),
      auth_epoch: u.auth_epoch,
      expires_at: new Date(Date.now() + 28800000).toISOString(),
    });
    reply.header("Set-Cookie", cookie + "=" + token + cookieOpts);
    return current({ headers: { cookie: cookie + "=" + token } });
  }
  let s = current(req);
  if (p.tenantId) must(p.tenantId === tid());
  if (req.method !== "GET")
    must(req.headers["x-csrf-token"] === s.csrfToken, 403, "请求凭据已变化");
  if (op === "getSession") return s;
  if (op === "deleteSession" || op === "updatePassword") {
    if (op === "updatePassword") {
      let u = by("app_user", s.userId);
      must(
        verifySync(u.password_hash, b.currentPassword) &&
          b.newPassword.length >= 12,
        422,
        "原密码不正确或新密码过短",
      );
      upd("app_user", u.id, {
        password_hash: hashSync(b.newPassword),
        must_change_password: 0,
        auth_epoch: u.auth_epoch + 1,
      });
    } else {
      let raw = /hcSession=([a-f0-9]+)/.exec(req.headers.cookie)[1];
      upd("session", rows("session", "token_hash=?", sha(raw))[0].id, {
        revoked_at: now(),
      });
    }
    reply.header("Set-Cookie", cookie + "=; Max-Age=0" + cookieOpts);
    return { id: s.userId };
  }
  must(!s.mustChangePassword, 403, "请先修改初始密码");
  let perm = C().operation["x-permission"];
  must(
    perm === "scoped" || s.permissions.includes(perm),
    403,
    "当前角色没有此操作权限",
  );
  let route = op + JSON.stringify(p),
    ik = req.headers["idempotency-key"],
    hash = sha(JSON.stringify(b)),
    prev =
      ik &&
      rows(
        "idempotency_record",
        "actor_id=? and route_key=? and idem_key=? and expires_at>?",
        C().actorId,
        route,
        ik,
        now(),
      )[0];
  if (req.method === "POST")
    must(
      typeof ik === "string" && ik.length > 0 && ik.length <= 160,
      400,
      "缺少有效幂等键",
    );
  if (prev) {
    must(prev.request_hash === hash, 409, "同一请求键已用于不同内容");
    const k=prev.resource_id;
    if (op === "createTacticalPlan") {
      try {
        return planning("getTacticalPlan", { planId: k }, {});
      } catch {
        return { id: k };
      }
    }
    switch(op){
      case "createUser": return directory("getUser",{userId:k},{},{});
      case "createOrgUnit":return must(directory("listOrgUnits",{},{},{}).find(x=>x.id===k));
      case "createArea":return must(planning("getStrategyMap",p,{}).areas.find(x=>x.id===k));
      case "createGoal":return planning("getGoal",{goalId:k},{});
      case "createPublication":return planning("getPublication",{...p,versionId:k},{}).publication;
      case "createAlignment":return must(planning("getAlignment",p,{}).links.find(x=>x.id===k));
      case "createMetric":return must(measure("listMetrics",{},{},{}).find(x=>x.id===k));
      case "createObservation":return measure("getObservation",{observationId:k},{},{});
      case "createReview":return must(measure("listReviews",p,{},{}).find(x=>x.id===k));
      case "createSop":return sops("getSop",{sopId:k},{},{});
      case "publishSopVersion":return sops("getSopVersion",{...p,versionId:k},{},{});
      default:return {id:k};
    }
  }
  let result =
    directory(op, p, b, q) ??
    planning(op, p, b) ??
    sops(op, p, b, q) ??
    measure(op, p, b, q);
  must(result !== undefined, 500, "未实现的操作");
  if (op === "updateGoal" || op === "createGoal")
    compute(by("plan_node", result.id));
  if (req.method !== "GET") {
    audit(op, result.id, {
      revision: result.revision,
      summary: b.changeSummary,
    });
    if (ik && req.method==="POST")
      ins("idempotency_record", {
        actor_id: C().actorId,
        route_key: route,
        idem_key: ik,
        request_hash: hash,
        resource_id: result.id,
        expires_at: new Date(Date.now() + 86400000).toISOString(),
      });
  }
  if (Array.isArray(result)) {
    let pageNum = Number(q.pageNum || 1),
      pageSize = Number(q.pageSize || 20);
    must(
      Number.isInteger(pageNum) &&
        pageNum > 0 &&
        Number.isInteger(pageSize) &&
        pageSize > 0 &&
        pageSize <= 100,
      400,
      "分页参数无效",
    );
    return {
      pageNum,
      pageSize,
      total: result.length,
      items: result.slice((pageNum - 1) * pageSize, pageNum * pageSize),
    };
  }
  return result;
}
for (let [path, methods] of Object.entries(spec.paths))
  for (let [method, operation] of Object.entries(methods)) {
    let schema = operation.requestBody?.content["application/json"].schema,
      validate = schema && ajv.compile({ $ref: "contract" + schema.$ref });
    app.route({
      method: method.toUpperCase(),
      url: "/api/v1" + path.replace(/\{(\w+)\}/g, ":$1"),
      handler: (req, reply) =>
        ctx.run({ operation, headers: req.headers, requestId: id() }, () => {
          reply
            .header("X-Request-Id", C().requestId)
            .header("Cache-Control", "no-store");
          let b = req.body || {};
          if (validate && !validate(b))
            err(400, "表单字段无效：" + ajv.errorsText(validate.errors));
          let fn = () =>
              execute(
                operation.operationId,
                req.params,
                b,
                req.query,
                req,
                reply,
              ),
            r = method === "get" ? fn() : tx(fn);
          reply.code(method === "post" ? 201 : 200);
          return pack(r);
        }),
    });
  }
app.setErrorHandler((e, req, reply) => {
  let status =
    e.http ||
    (e.message.includes("UNIQUE constraint")
      ? 409
      : e.message.includes("constraint")
        ? 422
        : e.statusCode || 500);
  if (status >= 500) console.error(req.url, e);
  reply
    .code(status)
    .send(
      pack(
        {},
        e.code && /^\d{8}$/.test(e.code)
          ? e.code
          : status === 409
            ? "51000001"
            : status === 422
              ? "51000005"
              : status === 400
                ? "10000001"
                : "50000000",
        e.http
          ? e.message
          : status === 409
            ? "名称或编号已存在"
            : status === 422
              ? "数据不符合约束"
              : "请求处理失败",
      ),
    );
});
for (let [path, file, type] of [
  ...menus.map(m => [m.path, m.path === "/" ? "index.html" : `pages/${m.entry}.html`, "text/html"]),
  ["/app.css", "app.css", "text/css"],
])
  app.get(path, (req, reply) =>
    reply
      .type(type + "; charset=utf-8")
      .send(readFileSync(resolve(root, "public", file))),
  );
app.get("/pages/:asset", (req, reply) => {
  const asset=req.params.asset;
  if (!/^[A-Za-z0-9_-]+\.js$/.test(asset)) return reply.code(404).send();
  const file=resolve(root,"public/pages",asset);
  return existsSync(file)?reply.type("text/javascript; charset=utf-8").send(readFileSync(file)):reply.code(404).send();
});
app.get("/favicon.ico", (req, r) => r.code(204).send());
app.get("/health", () => ({
  status: "ok",
  database: one("pragma quick_check").quick_check,
}));
app.get("/bootstrap-session", (req, reply) =>
  ctx.run({}, () => {
    reply.header("Cache-Control", "no-store");
    try {
      return { session: current(req) };
    } catch (e) {
      if (e.http !== 401) throw e;
      return { session: null };
    }
  }),
);
app.get("/api/v1/workspaceContext", (req, reply) =>
  ctx.run({}, () => {
    let s = current(req);
    must(!s.mustChangePassword, 403, "请先修改初始密码");
    reply.header("Cache-Control", "no-store");
    return pack({
      displayName: user(s.userId).displayName,
      tenantName: one("select name from tenant where id=?", tid()).name,
      timezone: one("select timezone from tenant where id=?", tid()).timezone,
      metricVersions: boundCatalog(),
    });
  }),
);
const job = setInterval(() => {
  try {
    for (const t of all("select id from tenant where status='active'"))
      ctx.run({ tenantId: t.id, role: "admin" }, () =>
        tx(() => rows("plan_node", "kind='goal' AND status='active'").forEach((g) => compute(g))),
      );
  } catch (e) {
    console.error("进度补算失败", e.message);
  }
}, 60000);
job.unref();
const url = await app.listen({
  host: process.env.HOST || "127.0.0.1",
  port: Number(process.env.PORT || 4317),
});
console.log("衡策已启动：" + url);
