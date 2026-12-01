import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import Decimal from "decimal.js";
import { periodAt } from "./metric-period.ts";

// Called within the store's migration transaction; no import of the live store.
export function migrateMetrics(db, sqlPath) {
  db.exec(readFileSync(sqlPath, "utf8"));
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const groups = new Map();
  for (const row of all(`SELECT o.*, v.cadence, t.timezone
    FROM legacy_metric_observation o JOIN metric_version v
      ON v.tenant_id=o.tenant_id AND v.id=o.metric_version_id
    JOIN tenant t ON t.id=o.tenant_id
    WHERE NOT EXISTS (SELECT 1 FROM legacy_metric_observation c
      WHERE c.tenant_id=o.tenant_id AND c.supersedes_id=o.id)
    ORDER BY o.observed_at DESC,o.received_at DESC,o.id DESC`)) {
    // Legacy period was free text. The event date determines the canonical bucket.
    row.period = periodAt(row.observed_at, row.cadence, row.timezone);
    const key = JSON.stringify([row.tenant_id, row.metric_version_id, row.period]);
    if (!groups.has(key)) groups.set(key, new Map());
    const byGoal = groups.get(key);
    if (!byGoal.has(row.goal_id)) byGoal.set(row.goal_id, row);
  }
  for (const byGoal of groups.values()) {
    const values = [...byGoal.values()], first = values[0];
    if (values.some(r => !new Decimal(r.decimal_value).eq(first.decimal_value))) {
      db.prepare(`INSERT INTO metric_migration_conflict
        (tenant_id,id,metric_version_id,period,legacy_ids_json) VALUES(?,?,?,?,?)`)
        .run(first.tenant_id, randomUUID(), first.metric_version_id, first.period, JSON.stringify(values.map(r => r.id)));
    } else {
      // One canonical period value; do not sum duplicate per-goal reports.
      db.prepare(`INSERT INTO metric_observation
        (tenant_id,id,metric_version_id,period,decimal_value,source_type,evidence_ref,observed_at,received_at,actor_id)
        VALUES(?,?,?,?,?,?,?,?,?,?)`).run(first.tenant_id, first.id, first.metric_version_id,
          first.period, first.decimal_value, "manual", first.evidence_ref, first.observed_at, first.received_at, first.actor_id);
    }
  }
  for (const v of all("SELECT * FROM plan_node_version WHERE target_refs_json!='[]'")) {
    for (const t of JSON.parse(v.target_refs_json)) {
      const m = one("SELECT metric_id FROM metric_version WHERE tenant_id=? AND id=?", v.tenant_id, t.metricVersionId);
      if (m) db.prepare("INSERT OR IGNORE INTO metric_measure(tenant_id,id,goal_id,metric_id) VALUES(?,?,?,?)")
        .run(v.tenant_id, randomUUID(), v.node_id, m.metric_id);
    }
  }
  db.prepare("INSERT INTO schema_migration VALUES(3,?)").run(new Date().toISOString());
}
