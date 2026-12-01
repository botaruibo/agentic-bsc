"""逐操作调用交付的 OpenAPI，验证真实 HTTP 返回及数据库边界。"""
import json,sqlite3,tempfile,socket,uuid
from pathlib import Path
import requests
from jsonschema import Draft7Validator,RefResolver
from acceptance import ROOT,service

spec=json.loads((ROOT.parent/'一期技术方案/openapi.json').read_text());ops={o['operationId']:(m,p,o) for p,ms in spec['paths'].items() for m,o in ms.items()};seen=set()
def run(folder,url):
    creds={email.split('@')[0]:(email,pwd) for _,email,pwd in [l.split('\t') for l in (Path(folder)/'测试账号.txt').read_text().splitlines()]}
    store=sqlite3.connect(Path(folder)/'acceptance.sqlite')
    def client():
        http=requests.Session(); state={}
        def call(op,body=None,*,rev=None,expected=None,query=None,key=None,**args):
            m,path,o=ops[op];path=path.format(tenantId=args.pop('tenantId',state.get('tenantId','hengce-test')),**args)
            headers={'X-CSRF-Token':state.get('csrfToken',''),'Idempotency-Key':key or str(uuid.uuid4()),'X-Provisioning-Key':'local-suite-provision'}
            if rev is not None:headers['If-Match']=f'"{rev}"'
            r=http.request(m,url+'/api/v1'+path,json=body,headers=headers,params=query,timeout=5)
            assert r.status_code==(expected or (201 if m=='post' else 200)),(op,r.status_code,r.text)
            j=r.json()
            if expected and expected>=400:assert len(j['code'])==8 and j['code']!='0';return j['data']
            schema=o['responses'][str(r.status_code)]['content']['application/json']['schema']
            Draft7Validator(schema,resolver=RefResolver.from_schema(spec)).validate(j)
            seen.add(op)
            if op=='createSession':state.update(j['data'])
            return j['data']
        return call
    def logged(role):
        c=client();e,p=creds[role];c('createSession',{'tenantSlug':'hengce-test','email':e,'password':p});return c
    c=logged('admin'); c('getSession');w=c('getWorkspace');settings={k:w[k] for k in ['name','timezone','fiscalStartMonth','updateCadence','reviewTemplate']};c('updateWorkspace',settings,rev=w['revision']);c('listRoles')
    other=c('createTenant',{'slug':'acceptance-b','name':'隔离验收','timezone':'Asia/Shanghai','adminEmail':'other@example.test','adminName':'独立管理员','initialPassword':'Independent-Login42'});c('listUsers',tenantId=other['tenantId'],expected=404)
    org=c('createOrgUnit',{'name':'验收团队','parentId':'sales'});c('updateOrgUnit',{'name':'验收团队乙','parentId':'root'},orgId=org['id'],rev=org['revision']);c('listOrgUnits')
    u=c('createUser',{'email':'new@example.test','displayName':'临时验收员','orgId':'group','role':'member','temporaryPassword':'Temporary-Login42'});c('getUser',userId=u['id']);c('listUsers');c('listUsers',query={'purpose':'ownerPicker'})
    new=client();new('createSession',{'tenantSlug':'hengce-test','email':u['email'],'password':'Temporary-Login42'});new('listStrategyMaps',expected=403);new('updatePassword',{'currentPassword':'Temporary-Login42','newPassword':'Changed-Login42'});new('getSession',expected=401);new('createSession',{'tenantSlug':'hengce-test','email':u['email'],'password':'Changed-Login42'})
    edit={k:u[k] for k in ['displayName','orgId','email','role','status']};edit['role']='lead';c('updateUser',edit,userId=u['id'],rev=1);new('getSession',expected=401)
    fixed=c('getUser',userId='admin');c('updateUser',{**{k:fixed[k] for k in edit},'status':'disabled'},userId='admin',rev=1,expected=403)
    met={'name':'交付率','definition':'完成数除以总数','unit':'%','direction':'up','cadence':'月度','freshnessHours':72,'ownerUserId':'member','type':'manual','sourceType':'manual','sourceName':'验收台账','aggregation':'latest'}
    m=c('createMetric',{'code':'TEST','definition':met});m2=c('updateMetric',{**met,'name':'新版交付率'},metricId=m['id'],rev=1);c('listMetrics')
    a=c('createArea',{'name':'验收领域'},mapId='company');a=c('updateArea',{'name':'验收战略'},areaId=a['id'],rev=1)
    from datetime import date,datetime,timezone
    y=date.today().year;gb={'name':'验收目标','description':'描述','orgId':'group','ownerUserId':'member','responsibleRole':'member','periodStart':f'{y}-01-01','periodEnd':f'{y}-12-31','targets':[{'metricVersionId':m2['versionId'],'baseline':'0','target':'80','mandatory':True}]}
    g=c('createGoal',gb,areaId=a['id']);g=c('updateGoal',{**gb,'description':'已修改'},goalId=g['id'],rev=1);c('getGoal',goalId=g['id'])
    v={'changeSummary':'首版','executionMode':'human_led','approvalMode':'none','evidenceRequiredDefault':False,'steps':[{'name':'检查','description':'核对结果','executorType':'human','stepType':'human_task','approvalGate':False,'evidenceRequired':False}],'criteria':[{'description':'记录完整','criterionType':'manual','mandatory':True,'evidenceRequired':False}]}
    metadata={'name':'验收方法','category':'经营','description':'说明','ownerUserId':'gm'};sp=c('createSop',{**metadata,'code':'TEST','version':v});sv=sp['currentVersion']['id'];c('listSops');c('getSop',sopId=sp['id']);c('updateSop',{**metadata,'category':'客户经营'},sopId=sp['id'],rev=1);c('publishSopVersion',{**v,'changeSummary':'第二版'},sopId=sp['id']);c('listSopVersions',sopId=sp['id']);c('getSopVersion',sopId=sp['id'],versionId=sv)
    t={'name':'验收计划','orgId':'group','ownerUserId':'lead','restricted':False,'sopVersionId':sv};k=str(uuid.uuid4());plan=c('createTacticalPlan',t,goalId=g['id'],key=k);assert c('createTacticalPlan',t,goalId=g['id'],key=k)['id']==plan['id'];c('createTacticalPlan',{**t,'name':'另一计划'},goalId=g['id'],key=k,expected=409);c('getTacticalPlan',planId=plan['id']);c('updateTacticalPlan',{**t,'name':'验收新计划'},planId=plan['id'],rev=1);c('updateTacticalPlan',t,planId=plan['id'],rev=1,expected=412)
    link=c('createAlignment',{'fromGoalId':g['id'],'toGoalId':'g-ops'},mapId='company');c('getAlignment',mapId='company');c('createAlignment',{'fromGoalId':'g-ops','toGoalId':g['id']},mapId='company',expected=422);mp=c('getStrategyMap',mapId='company');c('deleteAlignment',linkId=link['id'],rev=mp['revision']);mp=c('listStrategyMaps')['items'][0]
    pub=c('createPublication',{'changeSummary':'验收发布'},mapId='company',rev=mp['revision']);c('listPublications',mapId='company');c('getPublication',mapId='company',versionId=pub['id'])
    c('archiveSop',sopId=sp['id'],rev=3);c('createTacticalPlan',{**t,'name':'引用归档'},goalId=g['id'],expected=422)
    try:store.execute("insert into sop_step(tenant_id,id,sop_version_id,step_no,name,description,step_type,executor_type) values('hengce-test','extra',?,3,'篡改','追加','action','human')",(sv,))
    except sqlite3.IntegrityError:store.rollback()
    else:raise AssertionError('已发布步骤集合应封存')
    oc={'metricVersionId':m2['versionId'],'period':date.today().isoformat()[:7],'value':'81','observedAt':datetime.now(timezone.utc).isoformat(),'evidenceRef':'验收记录'}
    emp=logged('member');o=emp('createObservation',oc);emp('createObservation',{**oc,'supersedesId':o['id'],'value':'82'});emp('listObservations',goalId=g['id']);snap=c('listSnapshots',goalId=g['id'])['items'][0];assert snap['status']=='met';emp('listGoalProgress');rv={'goalVersionId':g['versionId'],'snapshotId':snap['id'],'conclusion':'验收通过','nextStep':'继续观察'};c('createReview',rv,goalId=g['id']);c('listReviews',goalId=g['id']);emp('createReview',rv,goalId=g['id'],expected=403);emp('getTacticalPlan',planId='p-secret',expected=404);emp('createObservation',{**oc,'goalId':'g-team'},expected=400)
    logged('manager')('createObservation',oc,expected=403)
    detail=c('getMetric',metricId=m['id']);assert detail['series'][0]['value']=='82'
    c('listMetricObservations',metricId=m['id'],query={'versionId':m2['versionId']})
    # New nodes in an already-published map remain drafts; edits to a published node do not reset lifecycle.
    draft=c('createGoal',{**gb,'name':'未发布草稿'},areaId=a['id']);dg=draft['id'];assert draft['lifecycle']=='draft'
    dt=c('createTacticalPlan',{key:val for key,val in t.items() if key!='sopVersionId'},goalId=dg)
    c('voidGoal',goalId=dg,rev=1,expected=409);c('deleteGoal',goalId=dg,rev=1,expected=409)
    c('deleteTacticalPlan',planId=dt['id'],expected=428);c('deleteTacticalPlan',planId=dt['id'],rev=2,expected=412)
    emp('deleteTacticalPlan',planId=dt['id'],rev=1,expected=403)
    c('deleteTacticalPlan',planId=dt['id'],rev=1);c('deleteGoal',goalId=dg,rev=1);c('getGoal',goalId=dg,expected=404)
    assert c('updateGoal',gb,goalId=g['id'],rev=2)['lifecycle']=='published'
    c('deleteGoal',goalId=g['id'],rev=3,expected=409);c('deleteTacticalPlan',planId=plan['id'],rev=2,expected=409)
    c('voidGoal',goalId=g['id'],rev=3,expected=409);vk=str(uuid.uuid4())
    c('voidTacticalPlan',planId=plan['id'],rev=2,key=vk);c('voidTacticalPlan',planId=plan['id'],rev=2,key=vk)
    assert c('getTacticalPlan',planId=plan['id'])['lifecycle']=='voided'
    c('createAlignment',{'fromGoalId':g['id'],'toGoalId':'g-ops'},mapId='company')
    c('voidGoal',goalId=g['id'],rev=3);assert c('getGoal',goalId=g['id'])['lifecycle']=='voided'
    c('updateGoal',gb,goalId=g['id'],rev=4,expected=404);assert g['id'] not in [x['goalId'] for x in c('listGoalProgress')['items']]
    assert g['id'] not in [x['id'] for x in c('getAlignment',mapId='company')['goals']]
    history=c('getPublication',mapId='company',versionId=pub['id']);assert history['publication']['checksum']==pub['checksum']
    assert any(x['id']==g['id'] and any(y['id']==plan['id'] for y in x['tactics']) for a0 in history['tree']['areas'] for x in a0['goals'])
    c('listAuditEvents');c('deleteSession');c('getSession',expected=401)
    assert set(ops)==seen,sorted(set(ops)-seen);assert not store.execute('pragma foreign_key_check').fetchall();store.close();print(f'PASS {len(seen)}/{len(ops)} 个操作的真实 HTTP 成功响应及 schema，另测租户隔离、固定 Admin、旧会话、幂等、版本冲突、角色越权、归档与跨部门隐藏。')
if __name__=='__main__':
    with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
    with tempfile.TemporaryDirectory() as folder,service(folder,port) as url:run(folder,url)
