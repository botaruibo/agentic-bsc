import {calculationWindow, validateCalculationWindow} from "./calculation-window";

export function calculationDefinition(v, metrics, ownerUserId) {
  const rule = v.rule, a = metrics.find(m => m.id === rule?.a);
  const b = metrics.find(m => m.id === rule?.b);
  if (!v.name?.trim() || !a || (rule.fn === "ratio" && !b))
    throw Error("请填写名称并选择公式所需的指标");
  const issue = validateCalculationWindow(rule,a.definition.cadence);
  if (issue) throw Error(issue);
  const window = calculationWindow(rule);
  return {
    name:v.name.trim(), definition:`${v.name.trim()} · ${a.definition.name}的窗口计算`,
    unit:rule.fn === "ratio" ? "%" : a.definition.unit,
    cadence:a.definition.cadence, direction:["up","down","range"].includes(v.direction) ? v.direction : "up",
    freshnessHours:Number(v.freshnessHours || a.definition.freshnessHours),
    ownerUserId:v.ownerUserId || ownerUserId, type:"calculated", sourceType:"calculated",
    sourceName:"指标计算", aggregation:"latest",
    calculation:{fn:rule.fn, sourceVersionIds:rule.fn === "ratio" ? [a.versionId,b.versionId] : [a.versionId],
      window:window.window, periodCount:window.window === "periods" ? window.n : 1},
  };
}

// Only retire a local display after its server counterpart is confirmed. The
// original JSON remains as a backup; deterministic codes handle tab/retry races.
export async function migrateLocalCalculations(key, metrics, api, list, userId) {
  let local;
  try { local=JSON.parse(localStorage.getItem(key)||"[]"); } catch { return {metrics,error:"本地计算指标配置无法读取，请保留原数据后重试"}; }
  if (!Array.isArray(local) || !local.length) return {metrics,error:""};
  const remaining=[], errors=[];
  if (!localStorage.getItem(key+":backup")) localStorage.setItem(key+":backup",JSON.stringify(local));
  for (const rule of local) {
    try {
      if (!rule || typeof rule.id!=="string" || !rule.id) throw Error("本地计算配置缺少标识");
      const code=`CALC-${rule.id}`;
      let existing=metrics.find(m=>rule.baseMetricId ? m.id===rule.baseMetricId : m.code===code);
      if (existing?.definition.type !== "calculated") {
        if (rule.baseMetricId && !existing) throw Error("原指标不可用");
        const definition=calculationDefinition({name:rule.name,rule,...(existing ? {
          direction:existing.definition.direction,ownerUserId:existing.definition.ownerUserId,
          freshnessHours:existing.definition.freshnessHours,
        } : {})},metrics,userId);
        try {
          const saved=await api(existing?`/metrics/${existing.id}`:"/metrics",existing?"PUT":"POST",
            existing?definition:{code,definition},existing?.revision);
          metrics=[...metrics.filter(m=>m.id!==saved.id),saved];
        } catch (e) {
          const refreshed=await list("/metrics");
          existing=refreshed.find(m=>rule.baseMetricId ? m.id===rule.baseMetricId : m.code===code);
          if (existing?.definition.type !== "calculated") throw e;
          metrics=refreshed;
        }
      }
    } catch(e) { remaining.push(rule);errors.push(`${rule?.name || "未命名"}：${e.message}`); }
  }
  localStorage.setItem(key,JSON.stringify(remaining));
  return {metrics,error:errors.length?`部分计算指标尚未同步：${errors.join("；")}`:""};
}
