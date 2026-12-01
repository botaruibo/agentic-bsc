-- 指针移动后封存步骤集合，禁止绕过版本发布向历史 SOP 追加子项。
CREATE TRIGGER sop_step_sealed BEFORE INSERT ON sop_step
WHEN EXISTS (
  SELECT 1 FROM sop_version v
  JOIN sop_definition d ON d.tenant_id=v.tenant_id AND d.id=v.sop_id
  JOIN sop_version c ON c.tenant_id=d.tenant_id AND c.id=d.current_version_id
  WHERE v.tenant_id=NEW.tenant_id AND v.id=NEW.sop_version_id AND v.version_no<=c.version_no
) BEGIN SELECT RAISE(ABORT,'immutable published SOP'); END;
CREATE TRIGGER sop_criterion_sealed BEFORE INSERT ON sop_acceptance_criterion
WHEN EXISTS (
  SELECT 1 FROM sop_version v
  JOIN sop_definition d ON d.tenant_id=v.tenant_id AND d.id=v.sop_id
  JOIN sop_version c ON c.tenant_id=d.tenant_id AND c.id=d.current_version_id
  WHERE v.tenant_id=NEW.tenant_id AND v.id=NEW.sop_version_id AND v.version_no<=c.version_no
) BEGIN SELECT RAISE(ABORT,'immutable published SOP'); END;
UPDATE role SET label=CASE code WHEN 'gm' THEN '经理' WHEN 'manager' THEN '销售总监' WHEN 'lead' THEN '组长' WHEN 'member' THEN '普通员工' ELSE label END;
INSERT INTO schema_migration VALUES(2,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
