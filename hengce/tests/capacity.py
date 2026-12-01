"""一期试点规模的本机短时验收；不修改交付库。"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import socket,tempfile,time,sqlite3,requests,uuid
from acceptance import service
from math import ceil

def populate(path):
    db=sqlite3.connect(path);db.execute('pragma foreign_keys=on')
    def clone(table,source,new,changes):
        db.row_factory=sqlite3.Row
        row=dict(db.execute(f'select * from {table} where id=?',(source,)).fetchone())
        row.update(id=new,**changes);db.execute(f'insert into {table} values({",".join("?"*len(row))})',tuple(row.values()))
    orgcount=db.execute('select count(*) from org_unit').fetchone()[0]
    for i in range(100-orgcount):clone('org_unit','group',f'bench-org-{i}',dict(name=f'团队{i}',name_key=f'团队{i}'))
    u=db.execute("select actor_id from app_user where id='member'").fetchone()[0]
    for i in range(495):
        k=f'bench-u{i}';clone('actor',u,k,{})
        clone('app_user','member',k,dict(actor_id=k,email_key=f'u{i}@bench.test',display_name=f'成员{i}'))
        for tab,key,orig in [('appointment','actor_id',u),('org_membership','user_id','member')]:
            source=db.execute(f'select id from {tab} where {key}=?',(orig,)).fetchone()[0];clone(tab,source,k,{key:k})
    src=db.execute("select current_version_id from plan_node where id='p-sales'").fetchone()[0]
    for i in range(1000-db.execute('select count(*) from plan_node').fetchone()[0]):
        k=f'p{i}';clone('plan_node','p-sales',k,dict(current_version_id=None,name_key=k));clone('plan_node_version',src,'v'+k,dict(node_id=k,name=k));db.execute('update plan_node set current_version_id=? where id=?',('v'+k,k))
    source=db.execute('select id from metric_observation limit 1').fetchone()[0]
    for i in range(10000-db.execute('select count(*) from metric_observation').fetchone()[0]):clone('metric_observation',source,f'obs{i}',{})
    db.commit();db.close()
with tempfile.TemporaryDirectory() as folder:
    with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
    with service(folder,port) as url:
        populate(Path(folder)/'acceptance.sqlite')
        _,email,pwd=(Path(folder)/'测试账号.txt').read_text().splitlines()[0].split('\t')
        ses=requests.Session();base=url+'/api/v1';r=ses.post(base+'/sessions',json={'tenantSlug':'hengce-test','email':email,'password':pwd});r.raise_for_status();base+='/tenants/hengce-test'
        headers={'X-CSRF-Token':r.json()['data']['csrfToken']};cookie=ses.cookies.get_dict()
        def task(i):
            reader=i<30;times=[]
            with requests.Session() as c:
                c.cookies.update(cookie)
                for j in range(5):
                    start=time.perf_counter()
                    if reader:r=c.get(base+('/users?pageSize=20' if i%2 else '/orgUnits?pageSize=20'))
                    else:r=c.put(base+f'/orgUnits/bench-org-{i}',json={'name':f'并发团队{i}-{j}','parentId':'sales'},headers={**headers,'If-Match':f'"{j+1}"'})
                    r.raise_for_status();times.append((time.perf_counter()-start)*1000)
            return reader,times
        with ThreadPoolExecutor(33) as pool:res=list(pool.map(task,range(33)))
        def p95(flag):
            a=sorted(x for read,times in res if read==flag for x in times);return a[ceil(.95*len(a))-1]
        m=ses.get(base+'/strategyMaps/company').json()['data'];start=time.perf_counter()
        p=ses.post(base+'/strategyMaps/company/versions',json={'changeSummary':'容量验收'},headers={**headers,'If-Match':f'"{m["revision"]}"','Idempotency-Key':str(uuid.uuid4())});p.raise_for_status()
        print(f'读 P95 {p95(True):.1f} ms，写 P95 {p95(False):.1f} ms，千节点发布 {(time.perf_counter()-start)*1000:.1f} ms')
