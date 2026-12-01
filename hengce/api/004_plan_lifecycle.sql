ALTER TABLE plan_node ADD COLUMN ever_published INTEGER NOT NULL DEFAULT 0 CHECK(ever_published IN (0,1));
-- Restore publication membership by stable node ID, including earlier snapshots.
WITH published(tenant_id,id) AS (
  SELECT p.tenant_id,json_extract(g.value,'$.id') FROM strategy_map_version p,
    json_each(p.tree_json,'$.tree.areas') a,json_each(a.value,'$.goals') g
  UNION
  SELECT p.tenant_id,json_extract(t.value,'$.id') FROM strategy_map_version p,
    json_each(p.tree_json,'$.tree.areas') a,json_each(a.value,'$.goals') g,json_each(g.value,'$.tactics') t
)
UPDATE plan_node SET ever_published=1 WHERE (tenant_id,id) IN (SELECT tenant_id,id FROM published);
INSERT INTO schema_migration VALUES(4,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
