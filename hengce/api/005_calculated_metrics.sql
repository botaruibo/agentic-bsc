-- Versioned subtype: preserve existing metric_version rows and their manual-only
-- storage constraint; the presence of this row defines the calculated API type.
CREATE TABLE metric_calculation (
  tenant_id TEXT NOT NULL,
  metric_version_id TEXT NOT NULL,
  fn TEXT NOT NULL CHECK(fn IN ('sum','avg','min','max','ratio')),
  source_a_version_id TEXT NOT NULL,
  source_b_version_id TEXT,
  window TEXT NOT NULL CHECK(window IN ('periods','halfYear','year')),
  period_count INTEGER NOT NULL CHECK(period_count BETWEEN 1 AND 1200),
  PRIMARY KEY(tenant_id,metric_version_id),
  FOREIGN KEY(tenant_id,metric_version_id) REFERENCES metric_version(tenant_id,id),
  FOREIGN KEY(tenant_id,source_a_version_id) REFERENCES metric_version(tenant_id,id),
  FOREIGN KEY(tenant_id,source_b_version_id) REFERENCES metric_version(tenant_id,id),
  CHECK((fn='ratio' AND source_b_version_id IS NOT NULL AND source_a_version_id<>source_b_version_id)
    OR (fn<>'ratio' AND source_b_version_id IS NULL))
);
CREATE INDEX ix_calc_source_a ON metric_calculation(tenant_id,source_a_version_id);
CREATE INDEX ix_calc_source_b ON metric_calculation(tenant_id,source_b_version_id);
CREATE TRIGGER immutable_calculation_update BEFORE UPDATE ON metric_calculation BEGIN SELECT RAISE(ABORT,'immutable row'); END;
CREATE TRIGGER immutable_calculation_delete BEFORE DELETE ON metric_calculation BEGIN SELECT RAISE(ABORT,'immutable row'); END;
INSERT INTO schema_migration VALUES(5,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
