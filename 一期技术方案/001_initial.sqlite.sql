-- 001 / SQLite >= 3.38, fresh database; run once through migration runner.
PRAGMA foreign_keys=ON;
PRAGMA journal_mode=WAL;
PRAGMA busy_timeout=5000;
BEGIN IMMEDIATE;

CREATE TABLE schema_migration (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE tenant (
  id TEXT PRIMARY KEY NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active','suspended')),
  timezone TEXT NOT NULL,
  settings_json TEXT NOT NULL CHECK(json_valid(settings_json)),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0)
);

CREATE TABLE org_unit (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  parent_id TEXT,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active','archived')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,parent_id) REFERENCES org_unit(tenant_id,id),
  CHECK(id<>parent_id),
  UNIQUE(tenant_id,parent_id,name_key)
);

CREATE UNIQUE INDEX uq_org_root ON org_unit(tenant_id) WHERE parent_id IS NULL;

CREATE TABLE actor (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('human','agent','service')),
  PRIMARY KEY (tenant_id,id)
);

CREATE TABLE app_user (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  email_key TEXT NOT NULL,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 1 CHECK(must_change_password IN (0,1)),
  status TEXT NOT NULL CHECK (status IN ('active','disabled')),
  auth_epoch INTEGER NOT NULL DEFAULT 1,
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,actor_id) REFERENCES actor(tenant_id,id),
  UNIQUE(tenant_id,actor_id),
  UNIQUE(tenant_id,email_key)
);

CREATE TABLE role (
  code TEXT PRIMARY KEY NOT NULL,
  label TEXT NOT NULL
);

CREATE TABLE permission (
  code TEXT PRIMARY KEY NOT NULL
);

CREATE TABLE role_permission (
  role_code TEXT NOT NULL REFERENCES role(code),
  permission_code TEXT NOT NULL REFERENCES permission(code),
  PRIMARY KEY(role_code,permission_code)
);

CREATE TABLE org_membership (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  CHECK(valid_to IS NULL OR valid_to>valid_from),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,user_id) REFERENCES app_user(tenant_id,id),
  FOREIGN KEY (tenant_id,org_id) REFERENCES org_unit(tenant_id,id)
);

CREATE UNIQUE INDEX uq_org_membership_active ON org_membership(tenant_id,user_id) WHERE valid_to IS NULL;

CREATE TABLE appointment (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  role_code TEXT NOT NULL,
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  CHECK(valid_to IS NULL OR valid_to>valid_from),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,actor_id) REFERENCES actor(tenant_id,id),
  FOREIGN KEY (role_code) REFERENCES role(code)
);

CREATE UNIQUE INDEX uq_appointment_active ON appointment(tenant_id,actor_id) WHERE valid_to IS NULL;

CREATE TABLE session (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_hash TEXT NOT NULL,
  auth_epoch INTEGER NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,user_id) REFERENCES app_user(tenant_id,id)
);

CREATE TABLE strategy_map (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  current_version_id TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
  PRIMARY KEY (tenant_id,id),
  UNIQUE(tenant_id),
  FOREIGN KEY (tenant_id,id,current_version_id) REFERENCES strategy_map_version(tenant_id,map_id,id)
);

CREATE TABLE strategy_map_version (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  map_id TEXT NOT NULL,
  version_no INTEGER NOT NULL CHECK(version_no>0),
  tree_json TEXT NOT NULL CHECK(json_valid(tree_json)),
  tree_checksum TEXT NOT NULL,
  published_at TEXT NOT NULL,
  publisher_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,map_id) REFERENCES strategy_map(tenant_id,id),
  FOREIGN KEY (tenant_id,publisher_id) REFERENCES actor(tenant_id,id),
  UNIQUE(tenant_id,map_id,id),
  UNIQUE(tenant_id,map_id,version_no)
);

CREATE TABLE plan_node (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  map_id TEXT NOT NULL,
  parent_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('area','goal','tactic')),
  name_key TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  current_version_id TEXT,
  restricted INTEGER NOT NULL DEFAULT 0 CHECK(restricted IN (0,1)),
  status TEXT NOT NULL CHECK (status IN ('active','archived')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,map_id) REFERENCES strategy_map(tenant_id,id),
  UNIQUE(tenant_id,map_id,id),
  FOREIGN KEY (tenant_id,map_id,parent_id) REFERENCES plan_node(tenant_id,map_id,id),
  FOREIGN KEY (tenant_id,id,current_version_id) REFERENCES plan_node_version(tenant_id,node_id,id),
  CHECK((kind='area' AND parent_id IS NULL) OR (kind<>'area' AND parent_id IS NOT NULL)),
  CHECK(kind='tactic' OR restricted=0)
);

CREATE UNIQUE INDEX uq_node_sibling ON plan_node(tenant_id,map_id,coalesce(parent_id,''),name_key) WHERE status='active';

CREATE INDEX ix_node_parent ON plan_node(tenant_id,parent_id,position,id);

CREATE TABLE sop_definition (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  owner_user_id TEXT,
  current_version_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('active','archived')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,owner_user_id) REFERENCES app_user(tenant_id,id),
  UNIQUE(tenant_id,code),
  FOREIGN KEY (tenant_id,id,current_version_id) REFERENCES sop_version(tenant_id,sop_id,id)
);

CREATE TABLE sop_version (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  sop_id TEXT NOT NULL,
  version_no INTEGER NOT NULL CHECK(version_no>0),
  execution_mode TEXT NOT NULL CHECK (execution_mode IN ('human_led','hybrid','agent_led')),
  approval_mode TEXT NOT NULL CHECK (approval_mode IN ('none','always','step_gate')),
  default_approver_role TEXT REFERENCES role(code),
  default_timeout_minutes INTEGER CHECK(default_timeout_minutes IS NULL OR default_timeout_minutes>0),
  evidence_required_default INTEGER NOT NULL DEFAULT 0 CHECK(evidence_required_default IN (0,1)),
  change_summary TEXT NOT NULL,
  checksum TEXT NOT NULL,
  published_at TEXT NOT NULL,
  published_by TEXT NOT NULL,
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,sop_id) REFERENCES sop_definition(tenant_id,id),
  FOREIGN KEY (tenant_id,published_by) REFERENCES actor(tenant_id,id),
  UNIQUE(tenant_id,sop_id,id),
  UNIQUE(tenant_id,sop_id,version_no)
);

CREATE TABLE sop_step (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  sop_version_id TEXT NOT NULL,
  step_no INTEGER NOT NULL CHECK(step_no>0),
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  step_type TEXT NOT NULL CHECK (step_type IN ('action','approval','human_task','checkpoint')),
  executor_type TEXT NOT NULL CHECK (executor_type IN ('human','agent','system')),
  evidence_required INTEGER NOT NULL DEFAULT 0 CHECK(evidence_required IN (0,1)),
  timeout_minutes INTEGER CHECK(timeout_minutes IS NULL OR timeout_minutes>0),
  approval_gate INTEGER NOT NULL DEFAULT 0 CHECK(approval_gate IN (0,1)),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,sop_version_id) REFERENCES sop_version(tenant_id,id),
  UNIQUE(tenant_id,sop_version_id,step_no)
);

CREATE TABLE sop_acceptance_criterion (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  sop_version_id TEXT NOT NULL,
  criterion_no INTEGER NOT NULL CHECK(criterion_no>0),
  description TEXT NOT NULL,
  criterion_type TEXT NOT NULL CHECK (criterion_type IN ('threshold','manual','evidence','business_readback')),
  mandatory INTEGER NOT NULL DEFAULT 1 CHECK(mandatory IN (0,1)),
  evidence_required INTEGER NOT NULL DEFAULT 0 CHECK(evidence_required IN (0,1)),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,sop_version_id) REFERENCES sop_version(tenant_id,id),
  UNIQUE(tenant_id,sop_version_id,criterion_no)
);

CREATE TABLE plan_node_version (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  version_no INTEGER NOT NULL CHECK(version_no>0),
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  org_id TEXT,
  owner_user_id TEXT,
  responsible_role TEXT REFERENCES role(code),
  period_start TEXT,
  period_end TEXT,
  target_refs_json TEXT NOT NULL CHECK(json_valid(target_refs_json)),
  sop_version_id TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,node_id) REFERENCES plan_node(tenant_id,id),
  FOREIGN KEY (tenant_id,org_id) REFERENCES org_unit(tenant_id,id),
  FOREIGN KEY (tenant_id,owner_user_id) REFERENCES app_user(tenant_id,id),
  FOREIGN KEY (tenant_id,sop_version_id) REFERENCES sop_version(tenant_id,id),
  FOREIGN KEY (tenant_id,created_by) REFERENCES actor(tenant_id,id),
  UNIQUE(tenant_id,node_id,id),
  UNIQUE(tenant_id,node_id,version_no),
  CHECK(period_end IS NULL OR period_start<=period_end)
);

CREATE TRIGGER tactic_sop_only_insert BEFORE INSERT ON plan_node_version
WHEN NEW.sop_version_id IS NOT NULL
BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM plan_node n WHERE n.tenant_id=NEW.tenant_id AND n.id=NEW.node_id AND n.kind='tactic') THEN RAISE(ABORT,'sop only for tactic') END; END;

CREATE TABLE goal_alignment (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  from_goal_id TEXT NOT NULL,
  to_goal_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,from_goal_id) REFERENCES plan_node(tenant_id,id),
  FOREIGN KEY (tenant_id,to_goal_id) REFERENCES plan_node(tenant_id,id),
  CHECK(from_goal_id<>to_goal_id),
  UNIQUE(tenant_id,from_goal_id,to_goal_id)
);

CREATE TABLE metric_definition (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  code TEXT NOT NULL,
  current_version_id TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
  PRIMARY KEY (tenant_id,id),
  UNIQUE(tenant_id,code),
  FOREIGN KEY (tenant_id,id,current_version_id) REFERENCES metric_version(tenant_id,metric_id,id)
);

CREATE TABLE metric_version (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  metric_id TEXT NOT NULL,
  version_no INTEGER NOT NULL,
  name TEXT NOT NULL,
  definition TEXT NOT NULL,
  unit TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('up','down','range','milestone')),
  cadence TEXT NOT NULL,
  freshness_hours INTEGER NOT NULL CHECK(freshness_hours>0),
  created_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,metric_id) REFERENCES metric_definition(tenant_id,id),
  UNIQUE(tenant_id,metric_id,id),
  UNIQUE(tenant_id,metric_id,version_no)
);

CREATE TABLE metric_observation (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  metric_version_id TEXT NOT NULL,
  goal_id TEXT NOT NULL,
  period TEXT NOT NULL,
  decimal_value TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK(source_type='manual'),
  evidence_ref TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  supersedes_id TEXT,
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,metric_version_id) REFERENCES metric_version(tenant_id,id),
  FOREIGN KEY (tenant_id,goal_id) REFERENCES plan_node(tenant_id,id),
  FOREIGN KEY (tenant_id,actor_id) REFERENCES actor(tenant_id,id),
  FOREIGN KEY (tenant_id,supersedes_id) REFERENCES metric_observation(tenant_id,id)
);

CREATE INDEX ix_obs_cutoff ON metric_observation(tenant_id,goal_id,metric_version_id,period,observed_at,received_at);

CREATE TABLE progress_snapshot (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  goal_version_id TEXT NOT NULL,
  as_of TEXT NOT NULL,
  computed_at TEXT NOT NULL,
  rule_version TEXT NOT NULL,
  observation_set_json TEXT NOT NULL CHECK(json_valid(observation_set_json)),
  result_json TEXT NOT NULL CHECK(json_valid(result_json)),
  checksum TEXT NOT NULL,
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,goal_version_id) REFERENCES plan_node_version(tenant_id,id),
  UNIQUE(tenant_id,goal_version_id,as_of,checksum)
);

CREATE TABLE review_note (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  goal_version_id TEXT NOT NULL,
  snapshot_id TEXT,
  conclusion TEXT NOT NULL,
  next_step TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,goal_version_id) REFERENCES plan_node_version(tenant_id,id),
  FOREIGN KEY (tenant_id,snapshot_id) REFERENCES progress_snapshot(tenant_id,id),
  FOREIGN KEY (tenant_id,actor_id) REFERENCES actor(tenant_id,id)
);

CREATE TABLE audit_event (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  actor_id TEXT,
  appointment_id TEXT,
  request_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  change_json TEXT NOT NULL CHECK(json_valid(change_json)),
  created_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,actor_id) REFERENCES actor(tenant_id,id),
  FOREIGN KEY (tenant_id,appointment_id) REFERENCES appointment(tenant_id,id)
);

CREATE TABLE idempotency_record (
  tenant_id TEXT NOT NULL REFERENCES tenant(id),
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  route_key TEXT NOT NULL,
  idem_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,actor_id) REFERENCES actor(tenant_id,id),
  UNIQUE(tenant_id,actor_id,route_key,idem_key)
);

CREATE TRIGGER immutable_strategy_map_version_update BEFORE UPDATE ON strategy_map_version BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER immutable_strategy_map_version_delete BEFORE DELETE ON strategy_map_version BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER immutable_plan_node_version_update BEFORE UPDATE ON plan_node_version BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER immutable_plan_node_version_delete BEFORE DELETE ON plan_node_version BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER immutable_metric_version_update BEFORE UPDATE ON metric_version BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER immutable_metric_version_delete BEFORE DELETE ON metric_version BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER immutable_metric_observation_update BEFORE UPDATE ON metric_observation BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER immutable_metric_observation_delete BEFORE DELETE ON metric_observation BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER immutable_progress_snapshot_update BEFORE UPDATE ON progress_snapshot BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER immutable_progress_snapshot_delete BEFORE DELETE ON progress_snapshot BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER immutable_review_note_update BEFORE UPDATE ON review_note BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER immutable_review_note_delete BEFORE DELETE ON review_note BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER immutable_audit_event_update BEFORE UPDATE ON audit_event BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER immutable_audit_event_delete BEFORE DELETE ON audit_event BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER immutable_sop_version_update BEFORE UPDATE ON sop_version BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER immutable_sop_version_delete BEFORE DELETE ON sop_version BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER immutable_sop_step_update BEFORE UPDATE ON sop_step BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER immutable_sop_step_delete BEFORE DELETE ON sop_step BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER immutable_sop_acceptance_criterion_update BEFORE UPDATE ON sop_acceptance_criterion BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER immutable_sop_acceptance_criterion_delete BEFORE DELETE ON sop_acceptance_criterion BEGIN SELECT RAISE(ABORT,'immutable row'); END;

CREATE TRIGGER parent_type_insert BEFORE INSERT ON plan_node WHEN NEW.parent_id IS NOT NULL
 BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM plan_node p WHERE p.tenant_id=NEW.tenant_id AND p.map_id=NEW.map_id AND p.id=NEW.parent_id AND p.status='active' AND ((p.kind='area' AND NEW.kind='goal') OR (p.kind='goal' AND NEW.kind='tactic'))) THEN RAISE(ABORT,'invalid parent') END; END;

CREATE TRIGGER parent_type_update BEFORE UPDATE OF parent_id,kind ON plan_node WHEN NEW.parent_id IS NOT NULL
 BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM plan_node p WHERE p.tenant_id=NEW.tenant_id AND p.map_id=NEW.map_id AND p.id=NEW.parent_id AND p.status='active' AND ((p.kind='area' AND NEW.kind='goal') OR (p.kind='goal' AND NEW.kind='tactic'))) THEN RAISE(ABORT,'invalid parent') END; END;

INSERT INTO permission VALUES('audit.read');

INSERT INTO permission VALUES('map.publish');

INSERT INTO permission VALUES('member.manage');

INSERT INTO permission VALUES('member.read');

INSERT INTO permission VALUES('metric.manage');

INSERT INTO permission VALUES('observation.write');

INSERT INTO permission VALUES('org.write');

INSERT INTO permission VALUES('plan.read');

INSERT INTO permission VALUES('review.write');

INSERT INTO permission VALUES('sop.read');

INSERT INTO permission VALUES('sop.write');

INSERT INTO permission VALUES('structure.write');

INSERT INTO permission VALUES('tactic.write');

INSERT INTO permission VALUES('workspace.manage');

INSERT INTO role VALUES('admin','策略管理员');

INSERT INTO role_permission VALUES('admin','workspace.manage');

INSERT INTO role_permission VALUES('admin','member.manage');

INSERT INTO role_permission VALUES('admin','org.write');

INSERT INTO role_permission VALUES('admin','structure.write');

INSERT INTO role_permission VALUES('admin','tactic.write');

INSERT INTO role_permission VALUES('admin','map.publish');

INSERT INTO role_permission VALUES('admin','metric.manage');

INSERT INTO role_permission VALUES('admin','observation.write');

INSERT INTO role_permission VALUES('admin','review.write');

INSERT INTO role_permission VALUES('admin','sop.write');

INSERT INTO role_permission VALUES('admin','sop.read');

INSERT INTO role_permission VALUES('admin','plan.read');

INSERT INTO role_permission VALUES('admin','audit.read');

INSERT INTO role_permission VALUES('admin','member.read');

INSERT INTO role VALUES('gm','总经理');

INSERT INTO role_permission VALUES('gm','org.write');

INSERT INTO role_permission VALUES('gm','tactic.write');

INSERT INTO role_permission VALUES('gm','sop.write');

INSERT INTO role_permission VALUES('gm','sop.read');

INSERT INTO role_permission VALUES('gm','plan.read');

INSERT INTO role_permission VALUES('gm','observation.write');

INSERT INTO role_permission VALUES('gm','review.write');

INSERT INTO role VALUES('manager','总监');

INSERT INTO role_permission VALUES('manager','member.read');

INSERT INTO role_permission VALUES('manager','sop.read');

INSERT INTO role_permission VALUES('manager','plan.read');

INSERT INTO role_permission VALUES('manager','observation.write');

INSERT INTO role_permission VALUES('manager','review.write');

INSERT INTO role VALUES('lead','组长');

INSERT INTO role_permission VALUES('lead','sop.read');

INSERT INTO role_permission VALUES('lead','plan.read');

INSERT INTO role_permission VALUES('lead','observation.write');

INSERT INTO role_permission VALUES('lead','review.write');

INSERT INTO role VALUES('member','普通成员');

INSERT INTO role_permission VALUES('member','sop.read');

INSERT INTO role_permission VALUES('member','plan.read');

INSERT INTO role_permission VALUES('member','observation.write');

INSERT INTO schema_migration VALUES(1,strftime('%Y-%m-%dT%H:%M:%fZ','now'));

COMMIT;
