-- Metric observations belong to a versioned metric, never to a goal.
ALTER TABLE metric_definition ADD COLUMN owner_user_id TEXT NOT NULL DEFAULT 'admin';
ALTER TABLE metric_version ADD COLUMN metric_type TEXT NOT NULL DEFAULT 'manual' CHECK(metric_type='manual');
ALTER TABLE metric_version ADD COLUMN source_type TEXT NOT NULL DEFAULT 'manual' CHECK(source_type='manual');
ALTER TABLE metric_version ADD COLUMN source_name TEXT NOT NULL DEFAULT '手工填报';
ALTER TABLE metric_version ADD COLUMN aggregation TEXT NOT NULL DEFAULT 'latest' CHECK(aggregation IN ('latest','sum','avg'));

-- Preserve every old value, correction chain and goal attribution for audit.
ALTER TABLE metric_observation RENAME TO legacy_metric_observation;
CREATE TABLE metric_observation (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  metric_version_id TEXT NOT NULL,
  period TEXT NOT NULL,
  decimal_value TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK(source_type='manual'),
  evidence_ref TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  supersedes_id TEXT,
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,metric_version_id) REFERENCES metric_version(tenant_id,id),
  FOREIGN KEY(tenant_id,actor_id) REFERENCES actor(tenant_id,id),
  FOREIGN KEY(tenant_id,supersedes_id) REFERENCES metric_observation(tenant_id,id)
);
CREATE INDEX ix_metric_series ON metric_observation(tenant_id,metric_version_id,period,observed_at,received_at);
CREATE UNIQUE INDEX ix_metric_correction ON metric_observation(tenant_id,supersedes_id) WHERE supersedes_id IS NOT NULL;
CREATE TRIGGER immutable_series_update BEFORE UPDATE ON metric_observation BEGIN SELECT RAISE(ABORT,'immutable row'); END;
CREATE TRIGGER immutable_series_delete BEFORE DELETE ON metric_observation BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TABLE metric_measure (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  goal_id TEXT NOT NULL,
  metric_id TEXT NOT NULL,
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,goal_id,metric_id),
  FOREIGN KEY(tenant_id,goal_id) REFERENCES plan_node(tenant_id,id),
  FOREIGN KEY(tenant_id,metric_id) REFERENCES metric_definition(tenant_id,id)
);
CREATE TABLE metric_migration_conflict (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  metric_version_id TEXT NOT NULL,
  period TEXT NOT NULL,
  legacy_ids_json TEXT NOT NULL CHECK(json_valid(legacy_ids_json)),
  resolved_observation_id TEXT,
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,metric_version_id,period),
  FOREIGN KEY(tenant_id,metric_version_id) REFERENCES metric_version(tenant_id,id),
  FOREIGN KEY(tenant_id,resolved_observation_id) REFERENCES metric_observation(tenant_id,id)
);
