ALTER TABLE plan_node_version ADD COLUMN execution_percent INTEGER
  CHECK (execution_percent IS NULL OR (typeof(execution_percent)='integer' AND execution_percent BETWEEN 0 AND 100));
INSERT INTO schema_migration VALUES(7,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
