import Decimal from "decimal.js";
import { C, rows, by, ins, upd, now, must, sha, match, user, one, tid } from "./store.ts";
import { node, scope, version } from "./planning.ts";
import { cadences, localDate, periodAt, periodForDate, recentPeriods, windowPeriodCount, maxWindowPeriods } from "./metric-period.ts";
const timezone = () => one("SELECT timezone FROM tenant WHERE id=?", tid()).timezone;
const calculation = versionId => rows("metric_calculation", "metric_version_id=?", versionId)[0];
const seriesOf = id => one("SELECT series_id FROM metric_version_series WHERE tenant_id=? AND metric_version_id=?",tid(),id)?.series_id;
const seriesVersions = `SELECT metric_version_id FROM metric_version_series WHERE tenant_id=? AND series_id=?`;
const sourceIds = c => [c.source_a_version_id, c.source_b_version_id].filter(Boolean);
const calculationInput = c => ({
  fn: c.fn, sourceVersionIds: sourceIds(c), window: c.window, periodCount: c.period_count,
  sourceMetricIds: sourceIds(c).map(id => by("metric_version",id).metric_id),
});
export const canWriteMetric = m => C().role === "admin" || m.owner_user_id === C().userId;
function canReadMetric(m) {
  return canWriteMetric(m) || rows("plan_node", "kind='goal' AND status='active'").some(g =>
    scope(g) && JSON.parse(version(g).target_refs_json).some(t =>
      by("metric_version", t.metricVersionId).metric_id === m.id));
}
function metricAccess(id, write = false) {
  const m = by("metric_definition", id);
  must(canReadMetric(m));
  if (write) must(canWriteMetric(m), 403, "仅指标维护人或策略管理员可填报共享指标");
  return m;
}
function definition(v, m) {
  const c = calculation(v.id);
  return {
    name: v.name, definition: v.definition, unit: v.unit, direction: v.direction,
    cadence: cadences.includes(v.cadence) ? v.cadence : "月度",
    freshnessHours: v.freshness_hours, type: c ? "calculated" : v.metric_type,
    sourceType: c ? "calculated" : v.source_type, sourceName: v.source_name,
    aggregation: v.aggregation, ownerUserId: m.owner_user_id,
    ...(c ? {calculation: calculationInput(c)} : {}),
  };
}
export function boundCatalog() {
  const ids = new Set(
    rows("plan_node", "kind='goal' AND status='active'")
      .filter((g) => scope(g))
      .flatMap((g) =>
        JSON.parse(version(g).target_refs_json).map((t) => t.metricVersionId),
      ),
  );
  return [...ids].map((k) => {
    let v = by("metric_version", k), m = by("metric_definition", v.metric_id);
    return {
      ...definition(v, m),
      metricId: v.metric_id,
      versionId: k,
      versionNo: v.version_no,
      canWrite: !calculation(v.id) && canWriteMetric(m),
    };
  });
}
function metric(m) {
  let v = by("metric_version", m.current_version_id);
  return {
    id: m.id,
    code: m.code,
    versionId: v.id,
    versionNo: v.version_no,
    revision: m.revision,
    canWrite: !calculation(v.id) && canWriteMetric(m),
    definition: definition(v, m),
  };
}
export function saveMetric(b, key?) {
  let m = key && by("metric_definition", key);
  if (m) match(m);
  const d = key ? b : b.definition;
  const owner = d.ownerUserId || m?.owner_user_id || C().userId;
  must(user(owner).status === "active", 422, "指标维护人须为启用成员");
  must(cadences.includes(d.cadence), 422, "统计周期须为日度、月度、季度或年度");
  const calculated = d.type === "calculated", rule = d.calculation;
  if (calculated) {
    must(d.sourceType === "calculated" && rule && ["sum","avg","min","max","ratio"].includes(rule.fn),
      422, "请提供有效的计算规则");
    must(Array.isArray(rule.sourceVersionIds) && rule.sourceVersionIds.length === (rule.fn === "ratio" ? 2 : 1),
      422, "来源指标数量与计算函数不匹配");
    const inputs = rule.sourceVersionIds.map(id => by("metric_version", id));
    must(inputs.every(v => !calculation(v.id) && v.metric_id !== key), 422, "请选择其他手动指标作为来源");
    inputs.forEach(v => metricAccess(v.metric_id));
    must(new Set(inputs.map(v => v.metric_id)).size === inputs.length, 422, "分子和分母须为不同指标");
    must(inputs.every(v => v.cadence === inputs[0].cadence && v.unit === inputs[0].unit),
      422, "来源指标须为同周期、同单位");
    must(d.cadence === inputs[0].cadence && d.unit === (rule.fn === "ratio" ? "%" : inputs[0].unit),
      422, "计算指标的周期与单位须匹配来源和计算函数");
    must(["periods","halfYear","year"].includes(rule.window) && Number.isInteger(rule.periodCount) &&
      rule.periodCount >= 1 && rule.periodCount <= maxWindowPeriods, 422, "计算窗口无效");
    must(!(d.cadence === "年度" && rule.window === "halfYear"), 422, "年度指标无法拆分为半年");
    must(d.direction !== "milestone" && (d.aggregation || "latest") === "latest", 422, "计算指标支持数值方向，汇总方式须为最新值");
  } else {
    must((d.type || "manual") === "manual" && (d.sourceType || "manual") === "manual" && !rule,
      422, "手动指标不能包含计算规则");
  }
  must(d.direction !== "milestone" || (d.aggregation || "latest") === "latest", 422, "里程碑只支持最新值");
  let k = key || ins("metric_definition", { code: b.code, owner_user_id: owner }),
    rev = m ? m.revision + 1 : 1;
  let vid = ins("metric_version", {
    metric_id: k,
    version_no: rev,
    name: d.name,
    definition: d.definition,
    unit: d.unit,
    direction: d.direction,
    cadence: d.cadence,
    freshness_hours: d.freshnessHours,
    metric_type: "manual",
    source_type: "manual",
    source_name: d.sourceName?.trim() || "手工填报",
    aggregation: d.aggregation || "latest",
    created_at: now(),
  });
  if (!calculated) {
    const prev = m && by("metric_version",m.current_version_id);
    const priorSeries = prev && seriesOf(prev.id);
    const compatible = priorSeries && prev.unit === d.unit && prev.cadence === d.cadence &&
      prev.aggregation === (d.aggregation || "latest") && (prev.direction === "milestone") === (d.direction === "milestone");
    const mode = d.seriesPolicy || "auto";
    must(mode !== "reuse" || compatible,422,"单位、周期、样本类型或汇总方式不兼容，不能沿用数据序列");
    const reuse = compatible && (mode === "reuse" || (mode === "auto" &&
      prev.definition === d.definition && prev.source_name === (d.sourceName?.trim() || "手工填报")));
    const sid = reuse ? priorSeries : ins("metric_data_series",{metric_id:k});
    ins("metric_version_series",{id:undefined,metric_version_id:vid,metric_id:k,series_id:sid});
  } else ins("metric_calculation", {
    // This subtype uses the version ID as its composite primary key.
    id: undefined, metric_version_id: vid, fn: rule.fn,
    source_a_version_id: rule.sourceVersionIds[0], source_b_version_id: rule.sourceVersionIds[1] || null,
    window: rule.window, period_count: rule.periodCount,
  });
  upd("metric_definition", k, { current_version_id: vid, owner_user_id: owner, revision: rev });
  return metric(by("metric_definition", k));
}
const obs = (r) => ({
  id: r.id,
  input: {
    metricVersionId: r.metric_version_id,
    period: r.period,
    value: r.decimal_value,
    evidenceRef: r.evidence_ref,
    observedAt: r.observed_at,
    ...(r.supersedes_id ? { supersedesId: r.supersedes_id } : {}),
  },
  sourceType: "manual",
  actorId: r.actor_id,
  receivedAt: r.received_at,
});
function periodValue(v, period, at = now()) {
  const cache = C().metricValues ??= new Map();
  const key = JSON.stringify([v.id, period, at]);
  if (cache.has(key)) return cache.get(key);
  const rule = calculation(v.id);
  if (rule) {
    const result = calculatedValue(v, rule, period, at);
    cache.set(key, result);
    return result;
  }
  const sid = seriesOf(v.id);
  const conflicts = rows("metric_migration_conflict", `metric_version_id IN (${seriesVersions}) AND period=?`,tid(),sid,period);
  const records = rows("metric_observation",
    "series_id=? AND period=? AND observed_at<=? AND received_at<=? ORDER BY observed_at DESC,received_at DESC,id DESC",
    sid, period, at, at);
  const superseded = new Set(records.map(r => r.supersedes_id));
  const effective = records.filter(r => !superseded.has(r.id));
  const unresolved = conflicts.some(c => !records.some(r => r.id === c.resolved_observation_id));
  let result = { period, value: null, freshness: "missing", observationIds: [], pendingConfirmation: unresolved };
  if (!unresolved && effective.length) {
    const used = v.aggregation === "latest" ? effective.slice(0, 1) : effective;
    let value = used.reduce((sum, r) => sum.plus(r.decimal_value), new Decimal(0));
    if (v.aggregation === "avg") value = value.div(used.length);
    const oldest = Math.min(...used.map(r => Date.parse(r.observed_at)));
    result = {
      ...result,
      value: value.toDecimalPlaces(6).toFixed(),
      freshness: Date.parse(at) - oldest > v.freshness_hours * 3600000 ? "stale" : "fresh",
      observedAt: used[0].observed_at,
      evidenceRef: [...new Set(used.map(r => r.evidence_ref))].join("；"),
      observationIds: used.map(r => r.id),
    };
  }
  cache.set(key, result);
  return result;
}
// Display-only projection: never feeds calculations or authoritative snapshots.
function displayValue(v, period, at = now()) {
  const current = periodValue(v, period, at);
  if (calculation(v.id) || current.value != null || current.pendingConfirmation)
    return {...current, isFallback: false, requestedPeriod: period};
  const candidates = rows("metric_observation",
    "series_id=? AND period<? AND observed_at<=? AND received_at<=? GROUP BY period ORDER BY period DESC",
    seriesOf(v.id), period, at, at);
  for (const candidate of candidates) {
    const point = periodValue(v, candidate.period, at);
    if (point.value != null && !point.pendingConfirmation)
      return {...point, isFallback: true, requestedPeriod: period};
  }
  return {...current, isFallback: false, requestedPeriod: period};
}
function displayMeasures(g, snapshot, at) {
  const gv = version(g);
  if (localDate(at, timezone()) < gv.period_start) return snapshot.measures;
  return snapshot.measures.map(m => {
    const point = displayValue(by("metric_version", m.metricVersionId), m.period, at);
    if (!point.isFallback) return m;
    return {
      metricVersionId: m.metricVersionId, unit: m.unit,
      value: point.value, period: point.period, freshness: point.freshness,
      observedAt: point.observedAt, evidenceRef: point.evidenceRef,
      isFallback: true, requestedPeriod: m.period,
    };
  });
}
function calculatedValue(v, rule, period, at) {
  const tz = timezone(), today = localDate(at, tz);
  let end = period;
  if (v.cadence === "月度" || v.cadence === "季度" || v.cadence === "年度") {
    const year = Number(period.slice(0,4));
    const month = v.cadence === "年度" ? 12 : v.cadence === "季度" ? Number(period.slice(-1))*3 : Number(period.slice(5,7));
    end = new Date(Date.UTC(year,month,0,12)).toISOString().slice(0,10);
  }
  const anchor = `${end > today ? today : end}T12:00:00Z`;
  const count = windowPeriodCount(anchor,v.cadence,"UTC",rule.window,rule.period_count);
  const periods = recentPeriods(anchor,v.cadence,"UTC",count);
  const inputs = sourceIds(rule).map(id => by("metric_version",id));
  const series = inputs.map(input => periods.map(p => periodValue(input,p,at)));
  const points = series.flat(), pending = points.some(p => p.pendingConfirmation);
  const missing = points.filter(p => p.value == null).length;
  const observationIds = [...new Set(points.flatMap(p => p.observationIds))];
  const note = `${periods.at(-1)} 至 ${periods[0]} · 共 ${count} 期${missing ? ` · ${missing} 个缺失值按 0 计算` : ""}`;
  const result = {period, value:null, freshness:"missing", observationIds, pendingConfirmation:pending,
    calculationNote: pending ? "窗口内存在待确认数据" : note};
  if (pending) return result;
  const values = series.map(s => s.map(p => new Decimal(p.value ?? 0)));
  const totals = values.map(s => Decimal.sum(...s));
  if (rule.fn === "ratio" && totals[1].isZero())
    return {...result,calculationNote:"分母为零，无法计算"};
  const value = rule.fn === "ratio" ? totals[0].div(totals[1]).times(100)
    : rule.fn === "avg" ? totals[0].div(count)
    : rule.fn === "min" ? Decimal.min(...values[0])
    : rule.fn === "max" ? Decimal.max(...values[0]) : totals[0];
  // Historical periods are intentional inputs. Freshness follows the latest
  // effective observation of each source; genuinely missing inputs remain zero.
  const latest = series.map(s => s.map(p => p.observedAt).filter(Boolean).sort().at(-1));
  const observedAt = latest.filter(Boolean).sort().at(-1);
  return {...result,value:value.toDecimalPlaces(4).toFixed(),
    freshness:latest.some(t => t && Date.parse(at)-Date.parse(t)>v.freshness_hours*3600000) ? "stale" : "fresh",
    ...(observedAt ? {observedAt} : {}), evidenceRef:`计算指标 · ${note}`};
}
const snap = (r) =>
  r && {
    id: r.id,
    goalVersionId: r.goal_version_id,
    asOf: r.as_of,
    computedAt: r.computed_at,
    ruleVersion: r.rule_version,
    checksum: r.checksum,
    ...JSON.parse(r.result_json),
  };
export function compute(g, at = now()) {
  let v = version(g),
    targets = JSON.parse(v.target_refs_json),
    inputs = [],
    states = [],
    measures = targets.map((t) => {
      const m = by("metric_version", t.metricVersionId);
      const date = localDate(at, timezone());
      const period = periodForDate(date > v.period_end ? v.period_end : date, m.cadence);
      const o = date < v.period_start ? null : periodValue(m, period, at);
      let freshness = o?.freshness || "missing",
        s = { metricVersionId: m.id, unit: m.unit, freshness, period },
        met = false;
      if (o?.value !== null && o?.value !== undefined) {
        let x = new Decimal(o.value),
          pr =
            m.direction === "range"
              ? new Decimal(x.gte(t.lower) && x.lte(t.upper) ? 1 : 0)
              : m.direction === "milestone"
                ? new Decimal(x.eq(1) ? 1 : 0)
                : x
                    .minus(t.baseline)
                    .div(new Decimal(t.target).minus(t.baseline));
        met = pr.gte(1);
        Object.assign(s, {
          value: o.value,
          progress: pr.times(100).toFixed(2),
          evidenceRef: o.evidenceRef,
          observedAt: o.observedAt,
        });
        inputs.push(...o.observationIds);
      }
      if (t.mandatory)
        states.push(
          freshness === "fresh" ? (met ? "met" : "unmet") : "unknown",
        );
      return s;
    });
  let result = {
      status: states.includes("unmet")
        ? "unmet"
        : states.length && states.every((s) => s === "met")
          ? "met"
          : "unknown",
      measures,
    },
    ruleVersion = targets.some(t => calculation(t.metricVersionId)) ? "calculated-series.v2" : "data-series.v3",
    checksum = sha(JSON.stringify([v.id, ruleVersion, inputs, result])),
    last = rows(
      "progress_snapshot",
      "goal_version_id=? order by computed_at desc,id desc limit 1",
      v.id,
    )[0];
  if (last?.checksum === checksum) return snap(last);
  let k = ins("progress_snapshot", {
    goal_version_id: v.id,
    as_of: at,
    computed_at: now(),
    rule_version: ruleVersion,
    observation_set_json: JSON.stringify(inputs),
    result_json: JSON.stringify(result),
    checksum,
  });
  return snap(by("progress_snapshot", k));
}
export function measure(op, p, b, q = {}) {
  let cutoff = q.asOf || "9999",
    goals = rows("plan_node", "kind='goal' AND status='active'").filter((n) => scope(n)),
    g = p.goalId && node(p.goalId, "goal", ["createReview"].includes(op));
  switch (op) {
    case "listMetrics": {
      return rows("metric_definition")
        .filter(canReadMetric)
        .map(metric);
    }
    case "getMetric": {
      const m = metricAccess(p.metricId);
      const v = q.versionId ? by("metric_version", q.versionId) : by("metric_version", m.current_version_id);
      must(v.metric_id === m.id);
      const window = q.window || "periods";
      must(["periods", "halfYear", "year"].includes(window), 400, "计算窗口无效");
      const requestedCount = q.periodCount === undefined ? 4 : Number(q.periodCount);
      must((q.periodCount === undefined || /^[1-9][0-9]*$/.test(q.periodCount)) &&
        Number.isInteger(requestedCount) && requestedCount >= 1 && requestedCount <= maxWindowPeriods,
        400, `窗口期数须为 1–${maxWindowPeriods} 的整数`);
      must(!(window === "halfYear" && v.cadence === "年度"), 422, "年度指标无法拆分为半年，请使用季度、月度或日度来源");
      const at = now(), tz = timezone(), count = windowPeriodCount(at, v.cadence, tz, window, requestedCount);
      const periods = recentPeriods(at, v.cadence, tz, count);
      const visible = new Set(goals.map(g => g.id));
      return {
        ...metric(m), versionId: v.id, versionNo: v.version_no, definition: definition(v, m),
        canWrite: !calculation(v.id) && canWriteMetric(m),
        series: periods.map(period => periodValue(v, period, at)),
        displayValue: displayValue(v, periods[0], at),
        seriesWindow: { window, periodCount: count, startPeriod: periods.at(-1), endPeriod: periods[0], asOf: at, timezone: tz },
        versions: rows("metric_version", "metric_id=? ORDER BY version_no DESC", m.id)
          .map(x => ({ versionId: x.id, versionNo: x.version_no, unit: x.unit, seriesId:seriesOf(x.id) })),
        measures: rows("metric_measure", "metric_id=?", m.id)
          .filter(x => visible.has(x.goal_id))
          .flatMap(x => {
            const goal = by("plan_node", x.goal_id), gv = version(goal);
            return JSON.parse(gv.target_refs_json).filter(t => by("metric_version", t.metricVersionId).metric_id === m.id)
              .map(t => ({ id: x.id, goalId: x.goal_id, goalName: gv.name, ...t }));
          }),
        pendingPeriods: rows("metric_migration_conflict", `metric_version_id IN (${seriesVersions}) AND resolved_observation_id IS NULL`, tid(),seriesOf(v.id) ?? null)
          .map(x => ({ period: x.period, sourceCount: JSON.parse(x.legacy_ids_json).length })),
      };
    }
    case "listMetricObservations": {
      metricAccess(p.metricId);
      const ids = rows("metric_version", "metric_id=?", p.metricId).map(v => v.id);
      if (q.versionId) must(ids.includes(q.versionId));
      return rows("metric_observation", "received_at<=? ORDER BY observed_at DESC,received_at DESC,id DESC", cutoff)
        .filter(r => ids.includes(r.metric_version_id) && (!q.versionId || r.metric_version_id === q.versionId))
        .map(obs);
    }
    case "getObservation": {
      const o = by("metric_observation", p.observationId);
      metricAccess(by("metric_version", o.metric_version_id).metric_id, true);
      return obs(o);
    }
    case "createMetric":
      return saveMetric(b);
    case "updateMetric":
      return saveMetric(b, p.metricId);
    case "createObservation": {
      const v = by("metric_version", b.metricVersionId);
      metricAccess(v.metric_id, true);
      must(!calculation(v.id),422,"计算指标由来源自动计算，请填报来源指标");
      let when = new Date(b.observedAt).toISOString();
      must(
        when <= now() &&
          b.evidenceRef.trim() &&
          b.period === periodAt(when, v.cadence, timezone()),
        422,
        "观测时间不能晚于当前时间；业务周期须匹配观测时间和指标统计周期，并须提供证据",
      );
      if (v.direction === "milestone")
        must(["0", "1"].includes(b.value), 422, "里程碑仅接受 0 或 1");
      if (b.supersedesId) {
        let old = by("metric_observation", b.supersedesId);
        must(
          old.series_id === seriesOf(v.id) &&
            old.period === b.period &&
            !rows("metric_observation", "supersedes_id=?", old.id).length,
          422,
          "更正引用无效",
        );
      }
      let k = ins("metric_observation", {
        series_id: seriesOf(v.id),
        metric_version_id: b.metricVersionId,
        period: b.period,
        decimal_value: b.value,
        source_type: "manual",
        evidence_ref: b.evidenceRef,
        observed_at: when,
        received_at: now(),
        actor_id: C().actorId,
        supersedes_id: b.supersedesId,
      });
      for (const conflict of rows("metric_migration_conflict",
        `metric_version_id IN (${seriesVersions}) AND period=? AND resolved_observation_id IS NULL`, tid(),seriesOf(v.id), b.period))
        upd("metric_migration_conflict", conflict.id, { resolved_observation_id: k });
      C().metricValues = new Map();
      const peers = new Set(rows("metric_version_series","series_id=?",seriesOf(v.id)).map(s=>s.metric_version_id));
      for (const goal of rows("plan_node", "kind='goal' AND status='active'")) {
        if (JSON.parse(version(goal).target_refs_json).some(t => peers.has(t.metricVersionId) ||
          (calculation(t.metricVersionId) && sourceIds(calculation(t.metricVersionId)).some(id=>peers.has(id))))) compute(goal);
      }
      return obs(by("metric_observation", k));
    }
    case "listObservations": {
      const ids = JSON.parse(version(g).target_refs_json).map(t => seriesOf(t.metricVersionId));
      return rows(
        "metric_observation",
        "received_at<=? order by received_at desc",
        cutoff,
      ).filter(o => ids.includes(o.series_id)).map(obs);
    }
    case "listGoalProgress":
      return goals.map((g) => {
        const at = now();
        const snapshot = q.asOf ? snap(
          rows("progress_snapshot",
            "goal_version_id=? and as_of<=? and computed_at<=? order by computed_at desc,id desc limit 1",
            g.current_version_id, cutoff, cutoff)[0],
        ) : compute(g, at);
        return {
        goalId: g.id,
        goalName: version(g).name,
        snapshot,
        ...(!q.asOf ? {displayMeasures: displayMeasures(g, snapshot, at)} : {}),
      }; });
    case "listSnapshots":
      return rows(
        "progress_snapshot",
        "goal_version_id in (select id from plan_node_version where tenant_id=? and node_id=?) and computed_at<=? order by computed_at desc",
        C().tenantId,
        g.id,
        cutoff,
      ).map(snap);
    case "createReview": {
      must(g.current_version_id === b.goalVersionId, 412, "目标版本已变化");
      if (b.snapshotId)
        must(
          by("progress_snapshot", b.snapshotId).goal_version_id ===
            b.goalVersionId,
          422,
          "快照不属于本目标版本",
        );
      let at = now(),
        k = ins("review_note", {
          goal_version_id: b.goalVersionId,
          snapshot_id: b.snapshotId,
          conclusion: b.conclusion,
          next_step: b.nextStep,
          actor_id: C().actorId,
          created_at: at,
        });
      return { id: k, input: b, actorId: C().actorId, createdAt: at };
    }
    case "listReviews":
      return rows(
        "review_note",
        "goal_version_id in (select id from plan_node_version where tenant_id=? and node_id=?) order by created_at desc",
        C().tenantId,
        g.id,
      ).map((r) => ({
        id: r.id,
        input: {
          goalVersionId: r.goal_version_id,
          snapshotId: r.snapshot_id || undefined,
          conclusion: r.conclusion,
          nextStep: r.next_step,
        },
        actorId: r.actor_id,
        createdAt: r.created_at,
      }));
  }
}
