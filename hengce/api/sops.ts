import {
  C,
  rows,
  by,
  ins,
  upd,
  now,
  must,
  sha,
  match,
  sub,
  user,
} from "./store.ts";
function detail(v) {
  return {
    id: v.id,
    versionNo: v.version_no,
    executionMode: v.execution_mode,
    approvalMode: v.approval_mode,
    defaultApproverRole: v.default_approver_role || undefined,
    defaultTimeoutMinutes: v.default_timeout_minutes || undefined,
    evidenceRequiredDefault: !!v.evidence_required_default,
    changeSummary: v.change_summary,
    checksum: v.checksum,
    publishedAt: v.published_at,
    publishedBy: v.published_by,
    steps: rows("sop_step", "sop_version_id=? order by step_no", v.id).map(
      (s) => ({
        stepNo: s.step_no,
        name: s.name,
        description: s.description,
        stepType: s.step_type,
        executorType: s.executor_type,
        evidenceRequired: !!s.evidence_required,
        timeoutMinutes: s.timeout_minutes || undefined,
        approvalGate: !!s.approval_gate,
      }),
    ),
    criteria: rows(
      "sop_acceptance_criterion",
      "sop_version_id=? order by criterion_no",
      v.id,
    ).map((s) => ({
      criterionNo: s.criterion_no,
      description: s.description,
      criterionType: s.criterion_type,
      mandatory: !!s.mandatory,
      evidenceRequired: !!s.evidence_required,
    })),
  };
}
function format(d) {
  return {
    id: d.id,
    code: d.code,
    name: d.name,
    category: d.category,
    description: d.description,
    ownerUserId: d.owner_user_id,
    status: d.status,
    currentVersion: detail(by("sop_version", d.current_version_id)),
    revision: d.revision,
  };
}
function publish(d, b) {
  must(d.status === "active" && b.steps.length, 422, "归档或空步骤不能发布");
  must(
    b.approvalMode === "none" || b.defaultApproverRole,
    422,
    "请选择默认审批角色",
  );
  let k = ins("sop_version", {
    sop_id: d.id,
    version_no: rows("sop_version", "sop_id=?", d.id).length + 1,
    execution_mode: b.executionMode,
    approval_mode: b.approvalMode,
    default_approver_role: b.defaultApproverRole,
    default_timeout_minutes: b.defaultTimeoutMinutes,
    evidence_required_default: b.evidenceRequiredDefault,
    change_summary: b.changeSummary,
    checksum: sha(JSON.stringify(b)),
    published_at: now(),
    published_by: C().actorId,
  });
  b.steps.forEach((s, i) =>
    ins("sop_step", {
      sop_version_id: k,
      step_no: i + 1,
      name: s.name,
      description: s.description,
      step_type: s.stepType,
      executor_type: s.executorType,
      evidence_required: s.evidenceRequired,
      timeout_minutes: s.timeoutMinutes,
      approval_gate: s.approvalGate,
    }),
  );
  b.criteria.forEach((s, i) =>
    ins("sop_acceptance_criterion", {
      sop_version_id: k,
      criterion_no: i + 1,
      description: s.description,
      criterion_type: s.criterionType,
      mandatory: s.mandatory,
      evidence_required: s.evidenceRequired,
    }),
  );
  upd("sop_definition", d.id, {
    current_version_id: k,
    revision: d.current_version_id ? d.revision + 1 : 1,
  });
  return detail(by("sop_version", k));
}
export function sops(op, p, b, q) {
  let d = p.sopId && by("sop_definition", p.sopId);
  if (
    ["createSop", "updateSop", "archiveSop", "publishSopVersion"].includes(op)
  ) {
    for (let k of [d?.owner_user_id, b.ownerUserId].filter(Boolean)) {
      let u = user(k);
      must(
        C().role === "admin" || sub(u.orgId, C().orgId),
        403,
        "无权维护此 SOP",
      );
      if (k === b.ownerUserId) must(u.status === "active", 422, "维护人已停用");
    }
  }
  switch (op) {
    case "listSops":
      return rows("sop_definition")
        .filter(
          (x) =>
            (!q.status || x.status === q.status) && x.name.includes(q.q || ""),
        )
        .map((d) => ({
          id: d.id,
          code: d.code,
          name: d.name,
          category: d.category,
          status: d.status,
          revision: d.revision,
          currentVersionNo: by("sop_version", d.current_version_id).version_no,
          stepCount: rows("sop_step", "sop_version_id=?", d.current_version_id)
            .length,
        }));
    case "createSop": {
      let k = ins("sop_definition", {
        code: b.code,
        name: b.name,
        category: b.category,
        description: b.description,
        owner_user_id: b.ownerUserId,
        status: "active",
      });
      publish(by("sop_definition", k), b.version);
      return format(by("sop_definition", k));
    }
    case "getSop":
      return format(d);
    case "updateSop":
      match(d);
      upd("sop_definition", d.id, {
        name: b.name,
        category: b.category,
        description: b.description,
        owner_user_id: b.ownerUserId,
        revision: d.revision + 1,
      });
      return format(by("sop_definition", d.id));
    case "archiveSop":
      match(d);
      upd("sop_definition", d.id, {
        status: "archived",
        revision: d.revision + 1,
      });
      return { id: d.id };
    case "publishSopVersion":
      return publish(d, b);
    case "listSopVersions":
      return rows("sop_version", "sop_id=? order by version_no desc", d.id).map(
        (v) => {
          let {
            steps,
            criteria,
            defaultApproverRole,
            defaultTimeoutMinutes,
            evidenceRequiredDefault,
            ...r
          } = detail(v);
          return { ...r, stepCount: steps.length };
        },
      );
    case "getSopVersion":
      let v = by("sop_version", p.versionId);
      must(v.sop_id === d.id);
      return detail(v);
  }
}
