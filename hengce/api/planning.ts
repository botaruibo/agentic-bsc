import {
  C,
  rows,
  by,
  ins,
  upd,
  now,
  must,
  err,
  id,
  sha,
  match,
  sub,
  user,
  run,
  tid,
} from "./store.ts";
export const map = () => rows("strategy_map")[0],
  bump = () => {
    let m = map();
    upd("strategy_map", m.id, { revision: m.revision + 1 });
  };
export const version = (n) => by("plan_node_version", n.current_version_id);
export function scope(n, write = false) {
  let c = C(),
    v = version(n);
  if (c.role === "admin") return true;
  if (n.restricted && v.owner_user_id !== c.userId && v.org_id !== c.orgId)
    return false;
  if (c.role === "member" && write) return v.owner_user_id === c.userId;
  if (
    v.owner_user_id === c.userId ||
    (c.role === "gm" || c.role === "manager"
      ? sub(v.org_id, c.orgId)
      : v.org_id === c.orgId)
  )
    return true;
  return !write && ["gm", "manager"].includes(c.role) && sub(c.orgId, v.org_id);
}
const lifecycle = n => n.status === "active" ? (n.ever_published ? "published" : "draft") : (n.ever_published ? "voided" : "deleted");
export function node(k, kind, write = false, readVoided = false) {
  let n = by("plan_node", k);
  must(n.kind === kind && (n.status === "active" || (readVoided && lifecycle(n)==="voided")));
  if (kind !== "area") {
    must(scope(n));
    if (write) must(scope(n, true), 403, "该对象为只读");
  }
  return n;
}
export function tactic(n, v = version(n)) {
  let s = v.sop_version_id && by("sop_version", v.sop_version_id);
  return {
    lifecycle: lifecycle(n),
    id: n.id,
    goalId: n.parent_id,
    ...(v.execution_percent == null ? {} : {executionPercent:v.execution_percent}),
    versionId: v.id,
    name: v.name,
    orgId: v.org_id,
    ownerUserId: v.owner_user_id,
    restricted: !!n.restricted,
    revision: n.revision,
    access:
      n.status==="active" && ["admin", "gm"].includes(C().role) && scope(n, true) ? "manage" : "read",
    ...(s
      ? {
          sopVersionId: s.id,
          sopName: by("sop_definition", s.sop_id).name,
          sopVersionNo: s.version_no,
        }
      : {}),
  };
}
export function goal(n, v = version(n)) {
  return {
    lifecycle: lifecycle(n),
    id: n.id,
    areaId: n.parent_id,
    versionId: v.id,
    revision: n.revision,
    definition: {
      name: v.name,
      description: v.description,
      orgId: v.org_id,
      ownerUserId: v.owner_user_id,
      responsibleRole: v.responsible_role,
      periodStart: v.period_start,
      periodEnd: v.period_end,
      targets: JSON.parse(v.target_refs_json).map(t => ({
        ...t,
        measureId: rows("metric_measure", "goal_id=? AND metric_id=?", n.id,
          by("metric_version", t.metricVersionId).metric_id)[0]?.id,
      })),
    },
    tactics: rows("plan_node", "parent_id=? and kind='tactic' and status='active'", n.id)
      .filter((x) => scope(x))
      .map((x) => tactic(x)),
  };
}
export function tree() {
  let m = map();
  return {
    id: m.id,
    name: m.name,
    revision: m.revision,
    currentVersionId: m.current_version_id || undefined,
    areas: rows("plan_node", "kind='area'")
      .map((n) => ({
        id: n.id,
        name: version(n).name,
        versionId: n.current_version_id,
        revision: n.revision,
        goals: rows("plan_node", "parent_id=? and kind='goal' and status='active'", n.id)
          .filter((n) => scope(n))
          .map((n) => goal(n)),
      }))
      .filter((a) => ["admin", "gm"].includes(C().role) || a.goals.length),
  };
}
export function saveNode(kind, parent, b, key?, seedId?) {
  let old = key && node(key, kind, true);
  if (old) match(old);
  if (parent && kind === "tactic") node(parent, "goal", true);
  if (parent && kind === "goal") node(parent, "area");
  if (kind !== "area") {
    must(by("org_unit", b.orgId).status === "active", 422, "团队不可用");
    let who = user(b.ownerUserId);
    must(who.status === "active", 422, "负责人已停用");
    must(
      C().role === "admin" ||
        (sub(b.orgId, C().orgId) && sub(who.orgId, C().orgId)),
      403,
      "超出可管理团队",
    );
  }
  if (kind === "goal") {
    must(b.periodStart <= b.periodEnd, 422, "周期无效");
    let unique = new Set();
    for (let t of b.targets) {
      let m = by("metric_version", t.metricVersionId);
      must(!unique.has(m.metric_id), 422, "同一目标不能重复引用同一指标");
      unique.add(m.metric_id);
      must(
        m.direction === "up"
          ? +t.target > +t.baseline
          : m.direction === "down"
            ? +t.target < +t.baseline
            : m.direction === "range"
              ? +t.lower <= +t.upper
              : true,
        422,
        "指标阈值与方向不匹配",
      );
    }
  }
  if (b.sopVersionId) {
    let s = by("sop_version", b.sopVersionId);
    must(
      by("sop_definition", s.sop_id).status === "active" ||
        (old && version(old).sop_version_id === s.id),
      422,
      "SOP 已归档",
    );
  }
  let name = b.name.trim();
  must(name, 422, "名称不能为空");
  let n =
      old?.id ||
      ins("plan_node", {
        id: seedId || id(),
        map_id: map().id,
        parent_id: parent,
        kind,
        name_key: name.toLowerCase(),
        status: "active",
      }),
    rev = old ? old.revision + 1 : 1;
  const targets = (b.targets || []).map(t => {
    const m = by("metric_version", t.metricVersionId);
    let measure = rows("metric_measure", "goal_id=? AND metric_id=?", n, m.metric_id)[0];
    const measureId = measure?.id || ins("metric_measure", { goal_id: n, metric_id: m.metric_id });
    return { ...t, measureId };
  });
  let vid = ins("plan_node_version", {
    node_id: n,
    version_no: rev,
    name,
    description: b.description || "",
    org_id: b.orgId,
    owner_user_id: b.ownerUserId,
    responsible_role: b.responsibleRole,
    period_start: b.periodStart,
    period_end: b.periodEnd,
    target_refs_json: JSON.stringify(targets),
    execution_percent: kind === "tactic" && b.executionPercent === undefined && old
      ? version(old).execution_percent : kind === "tactic" ? b.executionPercent ?? null : null,
    sop_version_id: b.sopVersionId || null,
    created_at: now(),
    created_by: C().actorId,
  });
  upd("plan_node", n, {
    name_key: name.toLowerCase(),
    restricted: b.restricted ? 1 : 0,
    current_version_id: vid,
    revision: rev,
  });
  bump();
  let row = by("plan_node", n);
  return kind === "area"
    ? tree().areas.find((x) => x.id === n)
    : kind === "goal"
      ? goal(row)
      : scope(row)
        ? tactic(row)
        : { id: n };
}
function retire(kind, key, voiding) {
  const n=node(key,kind,true);
  match(n);
  must(Boolean(n.ever_published)===voiding,409,voiding?"未发布对象只能删除":"该对象曾随战略发布，只能作废");
  if(kind==="goal"){
    must(!rows("plan_node","parent_id=? and status='active'",key).length,409,"请先删除或作废目标下的所有有效行动计划");
    run("DELETE FROM goal_alignment WHERE tenant_id=? AND (from_goal_id=? OR to_goal_id=?)",tid(),key,key);
  }
  upd("plan_node",key,{status:"archived",revision:n.revision+1});
  bump();
  return {id:key};
}
function alignment() {
  let goals = rows("plan_node", "kind='goal' and status='active'"),
    visible = new Set(goals.filter((n) => scope(n)).map((n) => n.id)),
    edges = rows("goal_alignment");
  if (C().role !== "member") {
    let initial = new Set(visible);
    for (let e of edges)
      if (initial.has(e.from_goal_id) || initial.has(e.to_goal_id)) {
        visible.add(e.from_goal_id);
        visible.add(e.to_goal_id);
      }
  }
  return {
    goals: goals
      .filter((g) => visible.has(g.id))
      .map((n) => ({
        id: n.id,
        name: version(n).name,
        orgName: by("org_unit", version(n).org_id).name,
      })),
    links: edges
      .filter((e) => visible.has(e.from_goal_id) && visible.has(e.to_goal_id))
      .map((e) => ({
        id: e.id,
        fromGoalId: e.from_goal_id,
        toGoalId: e.to_goal_id,
      })),
  };
}
const pub = (r) => ({
  id: r.id,
  versionNo: r.version_no,
  publishedAt: r.published_at,
  checksum: r.tree_checksum,
});
export function planning(op, p, b) {
  let m = map();
  if (p.mapId) must(m.id === p.mapId);
  switch (op) {
    case "listStrategyMaps":
      return [tree()];
    case "getStrategyMap":
      return tree();
    case "createArea":
      return saveNode("area", null, b);
    case "updateArea":
      return saveNode("area", null, b, p.areaId);
    case "createGoal":
      return saveNode("goal", p.areaId, b);
    case "updateGoal":
      return saveNode("goal", null, b, p.goalId);
    case "getGoal":
      return goal(node(p.goalId, "goal",false,true));
    case "deleteGoal": return retire("goal",p.goalId,false);
    case "voidGoal": return retire("goal",p.goalId,true);
    case "createTacticalPlan":
      return saveNode("tactic", p.goalId, b);
    case "updateTacticalPlan":
      return saveNode("tactic", null, b, p.planId);
    case "getTacticalPlan":
      return tactic(node(p.planId, "tactic",false,true));
    case "deleteTacticalPlan": return retire("tactic",p.planId,false);
    case "voidTacticalPlan": return retire("tactic",p.planId,true);
    case "getAlignment":
      return alignment();
    case "createAlignment": {
      node(b.fromGoalId, "goal");
      node(b.toGoalId, "goal");
      let edges = rows("goal_alignment"),
        seen = new Set();
      function reaches(k) {
        if (k === b.fromGoalId) return true;
        if (seen.has(k)) return false;
        seen.add(k);
        return edges.some((e) => e.from_goal_id === k && reaches(e.to_goal_id));
      }
      must(!reaches(b.toGoalId), 422, "对齐关系不能形成环");
      let k = ins("goal_alignment", {
        from_goal_id: b.fromGoalId,
        to_goal_id: b.toGoalId,
      });
      bump();
      return { id: k, ...b };
    }
    case "deleteAlignment":
      match(m);
      by("goal_alignment", p.linkId);
      run(
        "delete from goal_alignment where tenant_id=? and id=?",
        tid(),
        p.linkId,
      );
      bump();
      return { id: p.linkId };
    case "createPublication": {
      match(m);
      // Same write transaction as validation and snapshot insertion; a rejected publish rolls this back.
      run("UPDATE plan_node SET ever_published=1 WHERE tenant_id=? AND map_id=? AND status='active' AND kind IN ('goal','tactic') AND ever_published=0",tid(),m.id);
      let t = tree();
      must(
        t.areas.some((a) => a.goals.length) &&
          t.areas.every((a) =>
            a.goals.every(
              (g) =>
                g.definition.targets.some((t) => t.mandatory) &&
                user(g.definition.ownerUserId).status === "active" &&
                g.tactics.every((t) => user(t.ownerUserId).status === "active"),
            ),
          ),
        422,
        "发布需要启用的责任人，每个目标至少一个必达指标",
      );
      let text = JSON.stringify({
        tree: t,
        alignments: alignment().links,
        summary: b.changeSummary,
      });
      let k = ins("strategy_map_version", {
        map_id: m.id,
        version_no: rows("strategy_map_version").length + 1,
        tree_json: text,
        tree_checksum: sha(text),
        published_at: now(),
        publisher_id: C().actorId,
      });
      upd("strategy_map", m.id, {
        current_version_id: k,
        revision: m.revision + 1,
      });
      return pub(by("strategy_map_version", k));
    }
    case "listPublications":
      return rows("strategy_map_version","1=1 order by version_no desc").map(r=>C().role==="admin"?pub(r):planning("getPublication",{versionId:r.id},{}).publication);
    case "getPublication": {
      let r = by("strategy_map_version", p.versionId),
        t = JSON.parse(r.tree_json).tree;
      t.areas = t.areas
        .map((a) => ({
          ...a,
          goals: a.goals
            .filter((g) => scope(by("plan_node", g.id)))
            .map((g) => ({
              ...g,
              tactics: g.tactics
                .filter((n) => scope(by("plan_node", n.id)))
                .map((n) => ({ ...n, access: "read" })),
            })),
        }))
        .filter((a) => C().role === "admin" || a.goals.length);
      return {
        publication: { ...pub(r), checksum: C().role==="admin"?r.tree_checksum:sha(JSON.stringify(t.areas)) },
        tree: t,
      };
    }
  }
}
