import React, {useState} from "react";
import { measureCompletion } from "./measure-completion";
import { measurePeriod } from "./GoalMeasures";

type Binding = {
  metricVersionId: string;
  baseline: string;
  target?: string;
  lower?: string;
  upper?: string;
  mandatory: boolean;
};
type Choice = {
  metricId: string;
  versionId: string;
  name: string;
  versionNo: number;
  direction: string;
  unit: string;
  type?: string;
};
export const emptyTarget = (): Binding => ({
  metricVersionId: "none",
  baseline: "0",
  target: "90",
  mandatory: true,
});
const decimal = "-?(0|[1-9][0-9]*)(\\.[0-9]{1,6})?";

export function savedTargets(values: Binding[], choices: Map<string, Choice>) {
  return values
    .filter((t) => t.metricVersionId !== "none")
    .map((t) => {
      const { metricVersionId, baseline, mandatory } = t;
      const m = choices.get(metricVersionId);
      if (!m) throw Error("指标口径已发生变化，请刷新后重试。");
      const base = { metricVersionId, baseline, mandatory };
      if (m.direction === "milestone")
        return { ...base, baseline: "0", target: "1" };
      if (m.direction === "range") {
        if (Number(t.lower) > Number(t.upper))
          throw Error(`${m.name}：区间下限不能大于上限。`);
        return { ...base, lower: t.lower, upper: t.upper };
      }
      if (
        m.direction === "up"
          ? Number(t.target) <= Number(baseline)
          : Number(t.target) >= Number(baseline)
      )
        throw Error(
          `${m.name}：目标值应${m.direction === "up" ? "高于" : "低于"}基准值。`,
        );
      return { ...base, target: t.target };
    });
}
export function TargetEditor({
  value,
  choices,
  change,
  observations = [],
}: {
  value: Binding[];
  choices: Choice[];
  change: (next: Binding[]) => void;
  observations?: { metricVersionId: string; value?: string; freshness?: string }[];
}) {
  const [type,setType]=useState("all"),[query,setQuery]=useState("");
  const filtered=choices.filter(m=>(type==="all" || (m.type||"manual")===type) &&
    m.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const set = (i: number, patch: Partial<Binding>) =>
    change(value.map((v, j) => (i === j ? { ...v, ...patch } : v)));
  const find = (id: string) => choices.find((m) => m.versionId === id);
  return (
    <fieldset>
      <legend>衡量指标</legend>
      <p>
        一个目标可引用多个独立指标。各目标共享同版本数值，阈值分别设置；必达项参与达标判断，参考项仅展示。关联固定到所选版本。
      </p>
      <div className="binding-filters">
        <label>筛选指标类型
          <select value={type} onChange={e=>setType(e.target.value)}>
            <option value="all">全部类型</option><option value="manual">手动</option><option value="calculated">计算</option>
          </select>
        </label>
        <label>搜索指标
          <input type="search" placeholder="输入指标名称" value={query} onChange={e=>setQuery(e.target.value)}/>
        </label>
      </div>
      {!filtered.length && <p role="status">没有符合条件的指标，已选绑定保持不变。</p>}
      {value.map((t, i) => {
        const m = find(t.metricVersionId);
        const numeric = (
          label: string,
          key: "baseline" | "target" | "lower" | "upper",
        ) => (
          <label>
            {label}
            <input
              required
              inputMode="decimal"
              pattern={decimal}
              title="请输入十进制数，最多 6 位小数"
              value={t[key] ?? ""}
              onChange={(e) => set(i, { [key]: e.target.value })}
            />
          </label>
        );
        return (
          <div className="binding" key={i}>
            <label>
              {i === 0 ? "主要指标" : `附加指标 ${i}`}
              <select
                value={t.metricVersionId}
                onChange={(e) => {
                  const id = e.target.value,
                    dir = find(id)?.direction;
                  set(i, {
                    metricVersionId: id,
                    baseline: dir === "down" ? "100" : "0",
                    target: dir === "milestone" ? "1" : "90",
                    lower: "0",
                    upper: "90",
                  });
                }}
              >
                <option value="none">暂不绑定</option>
                {m && !filtered.includes(m) && <option value={m.versionId}>{m.name} · {m.type==="calculated"?"计算":"手动"} · V{m.versionNo}（已选）</option>}
                {filtered.map((x) => (
                  <option
                    key={x.versionId}
                    value={x.versionId}
                    disabled={value.some(
                      (v, j) =>
                        j !== i &&
                        find(v.metricVersionId)?.metricId === x.metricId,
                    )}
                  >
                    {x.name} · {x.type==="calculated"?"计算":"手动"} · V{x.versionNo}
                  </option>
                ))}
              </select>
            </label>
            {m && (
              <>
                <p>
                  {
                    {
                      up: "越高越好",
                      down: "越低越好",
                      range: "区间达标",
                      milestone: "里程碑：0 未完成，1 已完成",
                    }[m.direction]
                  }{" "}
                  · 单位：{m.unit}
                </p>
                {m.type==="calculated" && <small>按已保存的来源版本和计算窗口自动取值，来源填报或更正后同步更新。</small>}
                {m.direction !== "milestone" && numeric("基准值", "baseline")}
                {m.direction === "range" ? (
                  <>
                    {numeric("区间下限", "lower")}
                    {numeric("区间上限", "upper")}
                  </>
                ) : (
                  m.direction !== "milestone" && numeric("目标值", "target")
                )}
                <p aria-live="polite" className="completion-preview">
                  完成率预览：{measureCompletion(m, t, observations.find(o => o.metricVersionId === t.metricVersionId)).label}
                  <small> · {measurePeriod(observations.find(o => o.metricVersionId === t.metricVersionId))}</small>
                  <small> · 基于该目标已加载的周期观测，修改阈值即时计算，保存后生效。</small>
                </p>
                <label>
                  必达指标
                  <input
                    type="checkbox"
                    checked={t.mandatory}
                    onChange={(e) => set(i, { mandatory: e.target.checked })}
                  />
                </label>
              </>
            )}
            {(m || value.length > 1) && (
              <button
                type="button"
                onClick={() =>
                  change(
                    value.length === 1
                      ? [emptyTarget()]
                      : value.filter((_, j) => i !== j),
                  )
                }
              >
                移除指标
              </button>
            )}
          </div>
        );
      })}
      <button type="button" onClick={() => change([...value, emptyTarget()])}>
        增加指标
      </button>
    </fieldset>
  );
}
