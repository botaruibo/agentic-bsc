import {
  C,
  tid,
  one,
  all,
  run,
  rows,
  by,
  ins,
  upd,
  now,
  must,
  err,
  match,
  sub,
  user,
  makeUser,
  roles,
  demo,
  tenantName,
} from "./store.ts";
export const permissions = (r) =>
  all("select permission_code from role_permission where role_code=?", r).map(
    (x) => x.permission_code,
  );
export function directory(op, p, b, q) {
  let c = C(),
    t = one("select * from tenant where id=?", tid()),
    workspace = () => ({
      id: t.id,
      name: t.name,
      timezone: t.timezone,
      ...JSON.parse(t.settings_json),
      revision: t.revision,
    });
  const orgAllowed = (k) => c.role === "admin" || sub(k, c.orgId),
    orgView = (o) => ({
      id: o.id,
      name: o.name,
      parentId: o.parent_id || undefined,
      revision: o.revision,
      memberCount:o.memberCount??one("select count(*) as n from org_membership where tenant_id=? and org_id=? and valid_to is null",tid(),o.id).n,
    });
  switch (op) {
    case "getWorkspace":
      return workspace();
    case "updateWorkspace":
      match(t);
      must(t.id !== demo || b.name === tenantName, 422, "测试租户名称固定");
      try {
        new Intl.DateTimeFormat("zh", { timeZone: b.timezone });
      } catch {
        err(422, "时区无效");
      }
      let { name, timezone, ...settings } = b;
      run(
        "update tenant set name=?,timezone=?,settings_json=?,revision=revision+1 where id=?",
        name,
        timezone,
        JSON.stringify(settings),
        tid(),
      );
      return { ...b, id: t.id, revision: t.revision + 1 };
    case "listRoles":
      return Object.keys(roles).map((code) => ({
        code,
        label: roles[code],
        permissions: permissions(code),
      }));
    case "listUsers": {
      let pick = q.purpose === "ownerPicker";
      must(
        pick
          ? ["admin", "gm"].includes(c.role)
          : permissions(c.role).includes("member.read"),
        403,
        "无权查看成员",
      );
      return all(`select u.id,u.display_name as displayName,u.email_key as email,
        m.org_id as orgId,a.role_code as role,u.status,u.revision from app_user u
        join org_membership m on m.tenant_id=u.tenant_id and m.user_id=u.id and m.valid_to is null
        join appointment a on a.tenant_id=u.tenant_id and a.actor_id=u.actor_id and a.valid_to is null
        where u.tenant_id=? order by u.id`,tid())
        .filter(
          (u) =>
            orgAllowed(u.orgId) &&
            (!q.q || (u.displayName + u.email).includes(q.q)) &&
            (!pick || u.status === "active") &&
            (pick || !q.orgId || u.orgId === q.orgId),
        )
        .map((u) =>
          pick
            ? {
                id: u.id,
                displayName: u.displayName,
                orgId: u.orgId,
                recommended: u.orgId === q.orgId,
              }
            : u,
        )
        .sort((a, b) => Number(!!b.recommended) - Number(!!a.recommended));
    }
    case "getUser": {
      let u = user(p.userId);
      must(orgAllowed(u.orgId));
      return u;
    }
    case "createUser":
      must(b.role !== "admin", 422, "Admin 使用固定特殊账号");
      by("org_unit", b.orgId);
      must(b.temporaryPassword.length >= 12, 422, "初始密码至少 12 位");
      return user(makeUser(b));
    case "updateUser": {
      let u = by("app_user", p.userId),
        old = user(u.id);
      match(u);
      must(
        u.id !== "admin" && b.role !== "admin",
        403,
        "固定 Admin 账号及角色不可修改",
      );
      by("org_unit", b.orgId);
      let at = now();
      if (b.orgId !== old.orgId) {
        run(
          "update org_membership set valid_to=? where tenant_id=? and user_id=? and valid_to is null",
          at,
          tid(),
          u.id,
        );
        ins("org_membership", {
          user_id: u.id,
          org_id: b.orgId,
          valid_from: at,
        });
      }
      if (b.role !== old.role) {
        run(
          "update appointment set valid_to=? where tenant_id=? and actor_id=? and valid_to is null",
          at,
          tid(),
          u.actor_id,
        );
        ins("appointment", {
          actor_id: u.actor_id,
          role_code: b.role,
          valid_from: at,
        });
      }
      upd("app_user", u.id, {
        display_name: b.displayName,
        email_key: b.email.toLowerCase(),
        status: b.status,
        revision: u.revision + 1,
        auth_epoch: u.auth_epoch + 1,
      });
      return user(u.id);
    }
    case "listOrgUnits":
      return all(`select o.*,coalesce(m.n,0) as memberCount from org_unit o left join
        (select org_id,count(*) as n from org_membership where tenant_id=? and valid_to is null group by org_id) m
        on o.id=m.org_id where o.tenant_id=? order by o.id`,tid(),tid())
        .filter((o) => orgAllowed(o.id) || o.id === c.orgId)
        .map(orgView);
    case "createOrgUnit":
    case "updateOrgUnit": {
      let parent = by("org_unit", b.parentId);
      must(orgAllowed(parent.id), 403, "上级组织不在管理范围");
      let n = b.name.trim();
      must(n, 422, "请输入团队名称");
      if (p.orgId) {
        let o = by("org_unit", p.orgId);
        match(o);
        must(
          o.parent_id && !sub(parent.id, o.id),
          422,
          "根不可迁移，且组织不可成环",
        );
        upd("org_unit", o.id, {
          name: n,
          name_key: n.toLowerCase(),
          parent_id: parent.id,
          revision: o.revision + 1,
        });
        return orgView(by("org_unit", o.id));
      }
      let k = ins("org_unit", {
        name: n,
        name_key: n.toLowerCase(),
        parent_id: parent.id,
        status: "active",
      });
      return orgView(by("org_unit", k));
    }
    case "listAuditEvents":
      return rows("audit_event", "1=1 order by created_at desc").map((x) => ({
        id: x.id,
        actorId: x.actor_id,
        operation: x.operation,
        resourceType: x.resource_type,
        resourceId: x.resource_id,
        requestId: x.request_id,
        changes: JSON.parse(x.change_json),
        createdAt: x.created_at,
      }));
  }
}
