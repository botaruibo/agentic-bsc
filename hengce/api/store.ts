import { DatabaseSync } from "node:sqlite";
import { AsyncLocalStorage } from "node:async_hooks";
import {
  readFileSync,
  mkdirSync,
  chmodSync,
  writeFileSync,
  copyFileSync,
  existsSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { hashSync } from "@node-rs/argon2";
import { migrateMetrics } from "./migrate-metrics.ts";
export const root = fileURLToPath(new URL("../", import.meta.url)),
  spec = JSON.parse(
    readFileSync(resolve(root, "../一期技术方案/openapi.json"), "utf8"),
  );
export const dbpath = process.env.HC_DB || resolve(root, "data/hengce.sqlite");
const seedpath = process.env.HC_SEED_DB
  ? resolve(root, process.env.HC_SEED_DB)
  : process.env.HC_DB
    ? ""
    : resolve(root, "seed/demo.sqlite");
mkdirSync(dirname(dbpath), { recursive: true, mode: 0o700 });
const copiedSeed = !existsSync(dbpath) && seedpath && existsSync(seedpath);
if (copiedSeed)
  copyFileSync(seedpath, dbpath);
export const db = new DatabaseSync(dbpath);
chmodSync(dbpath, 0o600);
if (copiedSeed && process.env.HC_TEST_PASSWORD) {
  if (process.env.HC_TEST_PASSWORD.length < 12)
    throw new Error("HC_TEST_PASSWORD 至少需要 12 个字符");
  db.prepare(
    "UPDATE app_user SET password_hash=?, must_change_password=0, auth_epoch=auth_epoch+1",
  ).run(hashSync(process.env.HC_TEST_PASSWORD));
}
export const one = (s, ...v) => db.prepare(s).get(...v),
  all = (s, ...v) => db.prepare(s).all(...v),
  run = (s, ...v) => db.prepare(s).run(...v);
if (!one("select 1 from sqlite_master where name='schema_migration'"))
  db.exec(
    readFileSync(
      resolve(root, "../一期技术方案/001_initial.sqlite.sql"),
      "utf8",
    ),
  );
db.exec(
  "PRAGMA foreign_keys=ON;PRAGMA busy_timeout=5000;PRAGMA journal_mode=WAL",
);
if (!one("select 1 from schema_migration where version=2")) tx(()=>db.exec(readFileSync(resolve(root,"api/002_sop_seal.sql"),"utf8")));
if (!one("select 1 from schema_migration where version=3"))
  tx(() => migrateMetrics(db, resolve(root, "api/003_metric_series.sql")));
if (!one("select 1 from schema_migration where version=4"))
  tx(()=>db.exec(readFileSync(resolve(root,"api/004_plan_lifecycle.sql"),"utf8")));
if (!one("select 1 from schema_migration where version=5"))
  tx(()=>db.exec(readFileSync(resolve(root,"api/005_calculated_metrics.sql"),"utf8")));
if (!one("select 1 from schema_migration where version=6"))
  tx(()=>{
    db.exec(readFileSync(resolve(root,"api/006_shared_series.sql"),"utf8"));
    if (one("SELECT 1 FROM metric_observation WHERE series_id IS NULL LIMIT 1") || one("PRAGMA foreign_key_check"))
      throw new Error("指标数据序列迁移校验失败");
  });
if (!one("select 1 from schema_migration where version=7"))
  tx(()=>db.exec(readFileSync(resolve(root,"api/007_tactic_progress.sql"),"utf8")));
export const ctx = new AsyncLocalStorage(),
  C = () => ctx.getStore(),
  tid = () => C().tenantId,
  id = randomUUID,
  now = () => new Date().toISOString(),
  sha = (s) => createHash("sha256").update(s).digest("hex");
export function err(
  status,
  msg,
  code = {
    400: "10000001",
    401: "10000002",
    403: "10000003",
    404: "10000004",
    409: "51000001",
    412: "10000005",
    428: "10000006",
    422: "51000005",
    429: "10000008",
    503: "10000007",
  }[status],
): never {
  throw Object.assign(new Error(msg), { http: status, code });
}
export const must = (x, s = 404, m = "记录不存在或不可见") => x || err(s, m);
export function tx(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    let v = fn();
    db.exec("COMMIT");
    return v;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export const rows = (table, where = "1=1", ...args) =>
  all(`select * from ${table} where tenant_id=? and ${where}`, tid(), ...args);
export const by = (table, key) =>
  must(one(`select * from ${table} where tenant_id=? and id=?`, tid(), key));
export function ins(table, obj) {
  const vals = Object.entries({ tenant_id: tid(), id: id(), ...obj }).filter(
    ([, v]) => v !== undefined,
  );
  run(
    `insert into ${table} (${vals.map(([k]) => k)}) values (${vals.map(() => "?")})`,
    ...vals.map(([, v]) => (typeof v === "boolean" ? Number(v) : v)),
  );
  return Object.fromEntries(vals.map(([k, v]) => [k, v])).id;
}
export function upd(table, key, data) {
  const entries = Object.entries(data);
  run(
    `update ${table} set ${entries.map(([k]) => k + "=?")} where tenant_id=? and id=?`,
    ...entries.map(([, v]) => v ?? null),
    tid(),
    key,
  );
}
export function match(row) {
  const h = C().headers["if-match"];
  if (!h) err(428, "缺少修订号");
  if (h !== `"${row.revision}"`) err(412, "数据已更新，请刷新后重试");
}
export const roles = {
  admin: "策略管理员",
  gm: "经理",
  manager: "销售总监",
  lead: "组长",
  member: "普通员工",
};
export const tenantName = "衡策测试租户",
  demo = "hengce-test";
export const sub = (o, parent) => {
  let units = C().orgParents??=new Map(rows("org_unit").map(x=>[x.id,x.parent_id])),
    seen = new Set();
  while (o && !seen.has(o)) {
    if (o === parent) return true;
    seen.add(o);
    o = units.get(o);
  }
  return false;
};
export function user(key) {
  let u = by("app_user", key),
    a = rows("appointment", "actor_id=? and valid_to is null", u.actor_id)[0],
    m = rows("org_membership", "user_id=? and valid_to is null", key)[0];
  return {
    id: key,
    displayName: u.display_name,
    email: u.email_key,
    orgId: m?.org_id,
    role: a?.role_code,
    status: u.status,
    revision: u.revision,
  };
}
export function makeUser(v, key = id(), fixed = false) {
  const actor = ins("actor", { kind: "human" });
  ins("app_user", {
    id: key,
    actor_id: actor,
    email_key: v.email.toLowerCase(),
    display_name: v.displayName,
    password_hash: hashSync(v.temporaryPassword),
    must_change_password: fixed ? 0 : 1,
    status: "active",
  });
  ins("org_membership", { user_id: key, org_id: v.orgId, valid_from: now() });
  ins("appointment", { actor_id: actor, role_code: v.role, valid_from: now() });
  return key;
}
export function provision(
  slug,
  name,
  email,
  displayName,
  password,
  timezone = "Asia/Shanghai",
) {
  run(
    "insert into tenant values(?,?,?,?,?,?,1)",
    tid(),
    slug,
    name,
    "active",
    timezone,
    JSON.stringify({
      fiscalStartMonth: 1,
      updateCadence: "月度",
      reviewTemplate: "进展、差距与下一步",
    }),
  );
  let org = ins("org_unit", {
    id: "root",
    name: "管理团队",
    name_key: "管理团队",
    status: "active",
  });
  let uid = makeUser(
    {
      email,
      displayName,
      temporaryPassword: password,
      orgId: org,
      role: "admin",
    },
    "admin",
    slug === demo,
  );
  let map = ins("strategy_map", { id: "company", name: "公司战略规划" });
  return { tenantId: tid(), adminUserId: uid, mapId: map, rootOrgId: org };
}
export function audit(op, rid, changes = {}) {
  ins("audit_event", {
    actor_id: C().actorId,
    appointment_id: C().appointmentId,
    request_id: C().requestId || id(),
    operation: op,
    resource_type: op,
    resource_id: rid || tid(),
    change_json: JSON.stringify(changes),
    created_at: now(),
  });
}
export function seed(fn) {
  if (one("select id from tenant where slug=?", demo)) return;
  const file = resolve(dirname(dbpath), "测试账号.txt");
  const accounts = [];
  ctx.run(
    { tenantId: demo, role: "admin", userId: "admin", orgId: "root" },
    () =>
      tx(() => {
        const pass = () =>
          process.env.HC_TEST_PASSWORD || randomBytes(12).toString("base64url");
        const pw = pass();
        provision(demo, tenantName, "admin@hengce.test", "Admin", pw);
        accounts.push(["Admin", "admin@hengce.test", pw]);
        C().actorId = by("app_user", "admin").actor_id;
        for (let [key, parent, name] of [
          ["sales", "root", "销售团队"],
          ["group", "sales", "销售一组"],
          ["ops", "root", "运营团队"],
        ])
          ins("org_unit", {
            id: key,
            parent_id: parent,
            name,
            name_key: name,
            status: "active",
          });
        for (const [role, name, org] of [
          ["gm", "大刘总", "root"],
          ["manager", "王四通", "sales"],
          ["lead", "李大炮", "group"],
          ["member", "张小小", "group"],
        ]) {
          let pw = pass(),
            email = role + "@hengce.test";
          makeUser(
            {
              displayName: name,
              email,
              role,
              orgId: org,
              temporaryPassword: pw,
            },
            role,
            true,
          );
          accounts.push([name, email, pw]);
        }
        fn();
        audit("初始化测试租户", demo);
        writeFileSync(
          file,
          accounts.map((a) => a.join("\t")).join("\n") + "\n",
          { mode: 0o600 },
        );
      }),
  );
}
