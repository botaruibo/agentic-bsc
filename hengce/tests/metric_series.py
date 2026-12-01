"""Independent metric HTTP/UI regression and a real v2 -> v3 database migration."""
import json, socket, sqlite3, subprocess, tempfile, uuid
from datetime import datetime, timezone, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
import requests
from acceptance import ROOT, service

NOW = datetime.now(timezone.utc) - timedelta(seconds=2)
PERIOD = NOW.astimezone(ZoneInfo("Asia/Shanghai")).strftime("%Y-%m")
YEAR = NOW.year

def port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]

def client(url, email, password, slug="hengce-test"):
    http = requests.Session()
    r = http.post(url+"/api/v1/sessions", json={"tenantSlug":slug,"email":email,"password":password})
    assert r.status_code == 201, r.text
    session = r.json()["data"]
    def call(path, method="GET", body=None, status=None, rev=None, key=None):
        headers={"X-CSRF-Token":session["csrfToken"],"Idempotency-Key":key or str(uuid.uuid4())}
        if rev is not None: headers["If-Match"]=f'"{rev}"'
        r=http.request(method,url+"/api/v1/tenants/"+session["tenantId"]+path,json=body,headers=headers,timeout=8)
        assert r.status_code==(status or (201 if method=="POST" else 200)), (path,r.status_code,r.text)
        return r.json()["data"]
    return call

def legacy_fixture(folder):
    db=sqlite3.connect(Path(folder)/"acceptance.sqlite")
    db.executescript((ROOT.parent/"一期技术方案/001_initial.sqlite.sql").read_text())
    db.executescript((ROOT/"api/002_sop_seal.sql").read_text())
    stamp=NOW.isoformat()
    password_hash=subprocess.check_output(["node","--input-type=module","-e",
        "import {hashSync} from '@node-rs/argon2';console.log(hashSync('Metric-Migration42'))"],cwd=ROOT,text=True).strip()
    db.execute("INSERT INTO tenant VALUES(?,?,?,?,?,?,1)",("legacy","legacy-test","旧指标迁移","active","Asia/Shanghai",'{"fiscalStartMonth":1,"updateCadence":"月度","reviewTemplate":"复盘"}'))
    db.execute("INSERT INTO actor VALUES('legacy','actor','human')")
    db.execute("INSERT INTO org_unit(tenant_id,id,name,name_key,status) VALUES('legacy','root','管理团队','root','active')")
    db.execute("INSERT INTO app_user(tenant_id,id,actor_id,email_key,display_name,password_hash,must_change_password,status) VALUES('legacy','admin','actor','legacy@example.test','管理员',?,0,'active')",(password_hash,))
    db.execute("INSERT INTO appointment(tenant_id,id,actor_id,role_code,valid_from) VALUES('legacy','ap','actor','admin',?)",(stamp,))
    db.execute("INSERT INTO org_membership(tenant_id,id,user_id,org_id,valid_from) VALUES('legacy','om','admin','root',?)",(stamp,))
    db.execute("INSERT INTO strategy_map(tenant_id,id,name) VALUES('legacy','company','旧规划')")
    db.execute("INSERT INTO metric_definition(tenant_id,id,code) VALUES('legacy','legacy-m','LEGACY')")
    db.execute("INSERT INTO metric_version VALUES(?,?,?,?,?,?,?,?,?,?,?)",("legacy","legacy-v","legacy-m",1,"旧收入","旧台账","元","up","月度",100000,stamp))
    db.execute("UPDATE metric_definition SET current_version_id='legacy-v' WHERE tenant_id='legacy'")
    for key, kind, parent in [("area","area",None),("g1","goal","area"),("g2","goal","area")]:
        db.execute("INSERT INTO plan_node(tenant_id,id,map_id,parent_id,kind,name_key,status) VALUES('legacy',?,'company',?,?,?,'active')",(key,parent,kind,key))
        targets=[] if kind=="area" else [{"metricVersionId":"legacy-v","baseline":"0","target":"75","mandatory":True}]
        db.execute("""INSERT INTO plan_node_version(tenant_id,id,node_id,version_no,name,description,org_id,owner_user_id,
          responsible_role,period_start,period_end,target_refs_json,created_at,created_by)
          VALUES('legacy',?,?,1,?,'','root','admin','admin',?,?,?,?,'actor')""",
          (key+"v",key,key,f"{YEAR}-01-01",f"{YEAR}-12-31",json.dumps(targets),stamp))
        db.execute("UPDATE plan_node SET current_version_id=? WHERE tenant_id='legacy' AND id=?",(key+"v",key))
    previous = NOW.replace(day=1)-timedelta(days=1)
    entries=[("a1","g1","70",NOW,None),("a2","g2","80",NOW,None),
             ("a3","g1","20",previous,None),("a4","g2","30",previous,None),
             ("a5","g1","30",previous,"a3")]
    for oid,gid,value,at,correction in entries:
        db.execute("INSERT INTO metric_observation VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
          ("legacy",oid,"legacy-v",gid,at.strftime("%Y-%m"),value,"manual","原始台账 "+oid,at.isoformat(),at.isoformat(),"actor",correction))
    db.execute("INSERT INTO progress_snapshot VALUES(?,?,?,?,?,?,?,?,?)",
      ("legacy","old-snapshot","g1v",stamp,stamp,"progress.v1",'["a1"]','{"status":"unmet","measures":[]}',"unchanged"))
    db.commit()
    before=list(db.execute("SELECT * FROM metric_observation ORDER BY id"))
    db.close()
    return before, previous.strftime("%Y-%m")

def regression(folder, url):
    accounts={r[1].split("@")[0]:r[1:] for r in [l.split("\t") for l in (Path(folder)/"测试账号.txt").read_text().splitlines()]}
    admin=client(url,*accounts["admin"]); owner=client(url,*accounts["member"]); manager=client(url,*accounts["manager"])
    def metric(code, aggregation="latest", **extra):
        return admin("/metrics","POST",{"code":code,"definition":{
          "name":code,"definition":"独立台账","unit":"元","direction":"up","cadence":"月度","freshnessHours":100000,
          "ownerUserId":"member","type":"manual","sourceType":"manual","sourceName":"验收台账","aggregation":aggregation,**extra}})
    def observe(m,value,at=NOW,**extra):
        return {"metricVersionId":m["versionId"],"period":at.astimezone(ZoneInfo("Asia/Shanghai")).strftime("%Y-%m"),
                "value":value,"observedAt":at.isoformat(),"evidenceRef":"共享证据",**extra}
    m=metric("INDEPENDENT")
    key=str(uuid.uuid4()); body=observe(m,"90")
    first=owner("/observations","POST",body,key=key)
    assert owner("/observations","POST",body,key=key)["id"]==first["id"]
    assert owner(f"/metrics/{m['id']}")["series"][0]["value"]=="90"
    manager(f"/metrics/{m['id']}",status=404)  # unbound metrics remain private
    owner("/observations","POST",{**body,"goalId":"g-person"},status=400)
    area=admin("/strategyMaps/company/areas","POST",{"name":"共享指标回归"})
    def goal(name,target,org="group",person="member"):
        return admin(f"/areas/{area['id']}/goals","POST",{
          "name":name,"description":"","orgId":org,"ownerUserId":person,"responsibleRole":person,
          "periodStart":f"{YEAR}-01-01","periodEnd":f"{YEAR}-12-31",
          "targets":[{"metricVersionId":m["versionId"],"baseline":"0","target":target,"mandatory":True}]})
    g1=goal("阈值80","80"); g2=goal("阈值100","100"); hidden=goal("隐藏运营目标","85","ops","gm")
    snapshots={g["goalId"]:g["snapshot"] for g in owner("/goalProgress")["items"]}
    assert snapshots[g1["id"]]["measures"][0]["value"]==snapshots[g2["id"]]["measures"][0]["value"]=="90"
    assert snapshots[g1["id"]]["status"]=="met" and snapshots[g2["id"]]["status"]=="unmet"
    detail=owner(f"/metrics/{m['id']}")
    assert hidden["id"] not in [x["goalId"] for x in detail["measures"]]
    manager("/observations","POST",body,status=403)  # goal scope no longer confers metric write
    correction=owner("/observations","POST",observe(m,"95",supersedesId=first["id"]))
    owner("/observations","POST",observe(m,"96",supersedesId=first["id"]),status=422)
    assert len(owner(f"/metrics/{m['id']}/observations")["items"])==2
    for aggregation,expected in [("sum","30"),("avg","15")]:
        agg=metric("AGG_"+aggregation,aggregation)
        a=owner("/observations","POST",observe(agg,"10"));owner("/observations","POST",observe(agg,"20"))
        assert owner(f"/metrics/{agg['id']}")["series"][0]["value"]==expected
        owner("/observations","POST",observe(agg,"30",supersedesId=a["id"]))
        assert owner(f"/metrics/{agg['id']}")["series"][0]["value"]==("50" if aggregation=="sum" else "25")
    previous=NOW.replace(day=1)-timedelta(days=1)
    owner("/observations","POST",observe(m,"50",previous))
    series=owner(f"/metrics/{m['id']}")["series"]
    assert [x["value"] for x in series]==["95","50",None,None]
    owner("/observations","POST",observe(m,"1",NOW+timedelta(days=2)),status=422)
    owner("/observations","POST",observe(m,"1",period="2020-01"),status=422)
    newer=admin(f"/metrics/{m['id']}","PUT",{**m["definition"],"sourceName":"新版台账"},rev=m["revision"])
    assert owner(f"/metrics/{m['id']}")["series"][0]["value"] is None
    assert owner(f"/metrics/{m['id']}?versionId={m['versionId']}")["series"][0]["value"]=="95"
    old_measure=g1["definition"]["targets"][0]["measureId"]
    changed=admin(f"/goals/{g1['id']}","PUT",{**g1["definition"],"targets":[{**g1["definition"]["targets"][0],"metricVersionId":newer["versionId"]}]},rev=g1["revision"])
    assert changed["definition"]["targets"][0]["measureId"]==old_measure
    owner("/observations","POST",observe(newer,"100"))
    snapshots={g["goalId"]:g["snapshot"] for g in owner("/goalProgress")["items"]}
    assert snapshots[g1["id"]]["measures"][0]["value"]=="100"
    assert snapshots[g2["id"]]["measures"][0]["value"]=="95"
    for cadence,at,period in [("日度","2026-01-31T16:30:00Z","2026-02-01"),
                              ("季度","2026-03-31T16:30:00Z","2026-Q2"),
                              ("年度","2025-12-31T16:30:00Z","2026")]:
        x=metric("BOUNDARY_"+cadence,cadence=cadence)
        owner("/observations","POST",{**observe(x,"0"),"observedAt":at,"period":period})
        assert owner(f"/metrics/{x['id']}/observations")["items"][0]["input"]["period"]==period
    # A visible, unbound metric can be inspected and filled through the real UI.
    from playwright.sync_api import sync_playwright, expect
    with sync_playwright() as pw:
        browser=pw.chromium.launch()
        page=browser.new_page(viewport={"width":1440,"height":1000})
        errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
        page.goto(url);page.get_by_label("登录账号").fill(accounts["member"][0]);page.get_by_label("密码",exact=True).fill(accounts["member"][1])
        page.get_by_role("button",name="登录",exact=True).click()
        page.locator("nav").get_by_role("link",name="指标",exact=True).click()
        row=page.locator(".metric-row").filter(has=page.get_by_role("heading",name="INDEPENDENT",exact=True))
        row.get_by_role("button",name="查看指标",exact=True).click()
        dlg=page.get_by_role("dialog")
        expect(dlg.get_by_text("近期数值",exact=True)).to_be_visible()
        expect(dlg.locator(".metric-series")).to_contain_text("100元")
        dlg.get_by_label("口径版本").select_option(m["versionId"])
        expect(dlg.locator(".metric-series")).to_contain_text("95元")
        for width in [1440,768,390,320]:
            page.set_viewport_size({"width":width,"height":1000})
            assert page.evaluate("document.documentElement.scrollWidth===innerWidth")
            assert dlg.evaluate("(el)=>el.scrollWidth<=el.clientWidth+1")
        page.screenshot(path=str(Path(folder)/"metric-detail.png"),full_page=True)
        dlg.get_by_role("button",name="填报指标",exact=True).click()
        page.get_by_label("观测值",exact=True).fill("97")
        page.get_by_label("证据来源",exact=True).fill("界面共享填报")
        page.get_by_role("button",name="保存",exact=True).click()
        expect(page.get_by_role("status")).to_have_text("已保存")
        assert not errors,errors
        browser.close()
    print("PASS 独立填报、多目标共享/独立阈值、权限、隐藏关系、汇总、更正、幂等、版本隔离、时区边界、真实UI及四种宽度")

def migration_regression(folder,url,before,previous):
    c=client(url,"legacy@example.test","Metric-Migration42","legacy-test")
    d=c("/metrics/legacy-m")
    assert d["series"][0]["pendingConfirmation"] and d["series"][0]["value"] is None
    assert next(x for x in d["series"] if x["period"]==previous)["value"]=="30"
    assert len(d["measures"])==2
    c("/observations","POST",{"metricVersionId":"legacy-v","period":PERIOD,"value":"77",
      "observedAt":NOW.isoformat(),"evidenceRef":"统一确认"})
    assert c("/metrics/legacy-m")["series"][0]["value"]=="77"
    db=sqlite3.connect(Path(folder)/"acceptance.sqlite")
    assert list(db.execute("SELECT * FROM legacy_metric_observation WHERE tenant_id='legacy' ORDER BY id"))==before
    assert db.execute("SELECT checksum FROM progress_snapshot WHERE id='old-snapshot'").fetchone()[0]=="unchanged"
    assert not db.execute("PRAGMA foreign_key_check").fetchall()
    assert db.execute("SELECT COUNT(*) FROM schema_migration WHERE version=3").fetchone()[0]==1
    db.close()
    print("PASS v2→v3迁移：原始值/更正链/旧快照保留，同值去重、冲突隔离、统一确认和外键")

if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="hengce-series-") as folder:
        before,previous=legacy_fixture(folder)
        with service(folder,port()) as url:
            regression(folder,url)
            migration_regression(folder,url,before,previous)
        with service(folder,port()) as url:
            c=client(url,"legacy@example.test","Metric-Migration42","legacy-test")
            assert len(c("/metrics/legacy-m/observations")["items"])==2
        print("PASS 重启后迁移不重复、独立数值持久化")
