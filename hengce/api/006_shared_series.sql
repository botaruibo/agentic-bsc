-- A series belongs to exactly one metric. Manual versions reference it through
-- an immutable mapping so no existing immutable metric_version needs updating.
CREATE TABLE metric_data_series (
  tenant_id TEXT NOT NULL, id TEXT NOT NULL, metric_id TEXT NOT NULL,
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,metric_id,id),
  FOREIGN KEY(tenant_id,metric_id) REFERENCES metric_definition(tenant_id,id)
);
CREATE TABLE metric_version_series (
  tenant_id TEXT NOT NULL, metric_id TEXT NOT NULL, metric_version_id TEXT NOT NULL, series_id TEXT NOT NULL,
  PRIMARY KEY(tenant_id,metric_version_id),
  FOREIGN KEY(tenant_id,metric_id,metric_version_id) REFERENCES metric_version(tenant_id,metric_id,id),
  FOREIGN KEY(tenant_id,metric_id,series_id) REFERENCES metric_data_series(tenant_id,metric_id,id)
);
CREATE INDEX ix_versions_in_series ON metric_version_series(tenant_id,series_id);
CREATE TEMP TABLE assign_series AS
WITH RECURSIVE manual AS (
  SELECT v.* FROM metric_version v WHERE NOT EXISTS
  (SELECT 1 FROM metric_calculation c WHERE c.tenant_id=v.tenant_id AND c.metric_version_id=v.id)
), chain AS (
  SELECT v.*, v.id AS series_id FROM manual v WHERE NOT EXISTS
    (SELECT 1 FROM manual p WHERE p.tenant_id=v.tenant_id AND p.metric_id=v.metric_id AND p.version_no=v.version_no-1)
  UNION ALL
  SELECT v.*, CASE WHEN v.name=p.name AND v.definition=p.definition AND v.source_name=p.source_name
    AND v.unit=p.unit AND v.cadence=p.cadence AND v.aggregation=p.aggregation
    AND (v.direction='milestone')=(p.direction='milestone')
    AND NOT EXISTS (SELECT 1 FROM metric_observation o WHERE o.tenant_id=v.tenant_id AND o.metric_version_id=v.id)
    AND NOT EXISTS (SELECT 1 FROM metric_migration_conflict c WHERE c.tenant_id=v.tenant_id AND c.metric_version_id IN (v.id,p.id))
    THEN p.series_id ELSE v.id END
  FROM chain p JOIN manual v ON v.tenant_id=p.tenant_id AND v.metric_id=p.metric_id AND v.version_no=p.version_no+1
) SELECT tenant_id,metric_id,id AS metric_version_id,series_id FROM chain;
INSERT INTO metric_data_series SELECT DISTINCT tenant_id,series_id,metric_id FROM assign_series;
INSERT INTO metric_version_series SELECT * FROM assign_series;
DROP TABLE assign_series;
ALTER TABLE metric_observation ADD COLUMN series_id TEXT;
DROP TRIGGER immutable_series_update;
UPDATE metric_observation AS o SET series_id=(SELECT s.series_id FROM metric_version_series s
  WHERE s.tenant_id=o.tenant_id AND s.metric_version_id=o.metric_version_id);
CREATE TRIGGER immutable_series_update BEFORE UPDATE ON metric_observation BEGIN SELECT RAISE(ABORT,'immutable row'); END;
CREATE TRIGGER observation_series_guard BEFORE INSERT ON metric_observation WHEN NOT EXISTS (
  SELECT 1 FROM metric_version_series s WHERE s.tenant_id=NEW.tenant_id AND s.metric_version_id=NEW.metric_version_id AND s.series_id=NEW.series_id
) OR (NEW.supersedes_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM metric_observation old
  WHERE old.tenant_id=NEW.tenant_id AND old.id=NEW.supersedes_id AND old.series_id=NEW.series_id AND old.period=NEW.period))
BEGIN SELECT RAISE(ABORT,'inconsistent observation series'); END;
CREATE INDEX ix_data_series_period ON metric_observation(tenant_id,series_id,period,observed_at,received_at);
CREATE TRIGGER immutable_version_series_update BEFORE UPDATE ON metric_version_series BEGIN SELECT RAISE(ABORT,'immutable mapping'); END;
CREATE TRIGGER immutable_version_series_delete BEFORE DELETE ON metric_version_series BEGIN SELECT RAISE(ABORT,'immutable mapping'); END;
INSERT INTO schema_migration VALUES(6,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
