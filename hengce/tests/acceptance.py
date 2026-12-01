"""在独立数据库和端口验证五个角色，不改动交付租户。"""
import os, sys, sqlite3, tempfile, subprocess, time, urllib.request, socket, json
from contextlib import contextmanager
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

ROOT=Path(__file__).resolve().parents[1]
@contextmanager
def service(folder,port):
    log=open(Path(folder)/'server.log','a')
    p=subprocess.Popen(['node','--experimental-strip-types','api/server.ts'],cwd=ROOT,env={**os.environ,'PORT':str(port),'HC_DB':str(Path(folder)/'acceptance.sqlite'),'HC_PROVISION_KEY':'local-suite-provision'},stdout=log,stderr=subprocess.STDOUT)
    url=f'http://127.0.0.1:{port}'
    try:
        for _ in range(100):
            if p.poll() is not None: raise RuntimeError((Path(folder)/'server.log').read_text())
            try:
                with urllib.request.urlopen(url+'/health',timeout=.5) as r:
                    if json.load(r)['database']=='ok':break
            except OSError:time.sleep(.1)
        else:raise AssertionError('服务启动超时')
        yield url
    finally:p.terminate();p.wait(timeout=8);log.close()

def test(folder,port):
    with service(folder,port) as url,sync_playwright() as pw:
        browser=pw.chromium.launch();db=sqlite3.connect(Path(folder)/'acceptance.sqlite')
        accounts={email.split('@')[0]:(email,pwd) for _,email,pwd in [l.split('\t') for l in (Path(folder)/'测试账号.txt').read_text().splitlines()]}
        assert len(accounts)==5
        logs=[];failures=[]
        def login(role):
            ctx=browser.new_context();pg=ctx.new_page();pg.set_default_timeout(6000)
            pg.on('pageerror',lambda e:failures.append(str(e)))
            pg.on('console',lambda e:logs.append(e.text) if e.type=='error' else None)
            pg.goto(url);pg.get_by_label('登录账号').fill(accounts[role][0]);pg.get_by_label('密码',exact=True).fill(accounts[role][1]);pg.get_by_role('button',name='登录',exact=True).click();expect(pg.get_by_role('heading',name='目标进展',exact=True)).to_be_visible();return ctx,pg
        def btn(p,n):return p.get_by_role('button',name=n,exact=True)
        def nav(p,n):p.locator('nav').get_by_role("link",name=n,exact=True).click()
        def local(p,n):
            if p.locator('.topbar h1').inner_text()=='目标进展' and not p.locator('.decision-board').count():
                btn(p,'目标清单').click()
            return p.locator('section.panel').filter(has=p.get_by_role('heading',name=n,exact=True))
        def save(p):
            dlg=p.get_by_role('dialog');btn(dlg,'保存').click()
            if dlg.is_visible() and dlg.get_by_role('alert').count(): raise AssertionError(dlg.get_by_role('alert').inner_text())
            expect(dlg).to_have_count(0);expect(p.get_by_role('status')).to_have_text('已保存')
        def scalar(sql,*args):return db.execute(sql,args).fetchone()[0]
        def logout(ctx,p):btn(p,'退出').click();expect(btn(p,'登录')).to_be_visible();ctx.close()
        c,p=login('admin');nav(p,'平台管理');btn(p,'创建领域').click();p.get_by_label('领域名称').fill('验收战略领域');save(p)
        panel=local(p,'验收战略领域');btn(panel,'创建目标').click();p.get_by_label('目标名称').fill('验收销售目标');p.get_by_label('目标说明').fill('以销售台账作为观测依据');p.get_by_label('所属团队').select_option('sales');p.get_by_label('责任人').select_option('manager');p.get_by_label('主要指标').select_option(index=1);save(p)
        assert scalar("select count(*) from plan_node_version where name='验收销售目标'")==1
        btn(p,'成员').click();u=p.locator('article').filter(has_text='张小小');btn(u,'编辑成员').click();p.get_by_label('姓名').fill('张小小（验收）');save(p);p.reload();nav(p,'平台管理');btn(p,'成员').click();expect(p.get_by_text('张小小（验收）',exact=True)).to_be_visible()
        btn(p,'工作区').click();btn(p,'编辑工作区').click();p.get_by_label('复盘模板').fill('按证据说明进展');save(p)
        nav(p,'目标与计划');btn(p,'SOP 库').click();btn(p,'创建 SOP').click()
        for k,v in [('SOP 编码','QA-SOP'),('SOP 名称','验收跟进方法'),('说明','用于客户回访'),('执行步骤（每行一步）','查阅台账\n确认记录'),('验收条件（每行一条）','证据完整')]:p.get_by_label(k,exact=True).fill(v)
        save(p);btn(p,'查看 SOP').click();expect(p.get_by_text('确认记录',exact=True)).to_be_visible();btn(p,'关闭').click()
        assert scalar('select count(*) from sop_step')==2;logout(c,p);print('PASS Admin：初始化领域/目标、编辑成员和配置、SOP 首版')
        c,p=login('gm');assert p.get_by_role('link',name='平台管理',exact=True).count()==0;nav(p,'团队');btn(p,'创建团队').click();p.get_by_label('团队名称').fill('战略客户组');p.get_by_label('上级团队').select_option('sales');save(p);nav(p,'目标与计划')
        g=p.locator('article').filter(has=p.get_by_text('验收销售目标',exact=True));btn(g,'创建行动计划').click();p.get_by_label('计划名称').fill('验收行动计划');p.get_by_label('所属团队').select_option('sales');p.get_by_label('责任人').select_option('manager');p.get_by_label('SOP 版本').select_option(index=2);save(p)
        t=g.locator('.tactic').filter(has_text='验收行动计划')
        btn(t,'查看计划：验收行动计划').click();drawer=p.get_by_role('dialog')
        expect(drawer).to_contain_text('验收销售目标');expect(drawer).to_contain_text('验收跟进方法');p.keyboard.press('Escape')
        btn(p,'树形画板').click();board=p.get_by_role('region',name='公司战略树形画板')
        board.locator('.tree-tactic').filter(has_text='验收行动计划').click()
        btn(drawer,'编辑计划').click();p.get_by_label('计划名称').fill('验收行动计划修订');save(p)
        expect(board).to_contain_text('验收行动计划修订');btn(p,'层级列表').click()
        assert scalar("select count(*) from plan_node_version where name like '验收行动计划%' and sop_version_id is not null")==2
        btn(t,'编辑计划').click();p.get_by_label('敏感计划').check();save(p);p.reload();nav(p,'目标与计划');expect(p.get_by_text('验收行动计划修订',exact=True)).to_have_count(0);logout(c,p);print('PASS 经理：建团队、建计划、绑定 SOP、更新、保存后失去敏感计划可见权')
        c,p=login('manager');row=local(p,'验收销售目标');btn(row,'记录复盘').click();p.get_by_label('复盘结论').fill('销售总监核对完成');p.get_by_label('下一步').fill('补充回访记录');save(p);p.reload();btn(local(p,'验收销售目标'),'查看详情').click();expect(p.get_by_text('销售总监核对完成',exact=False)).to_be_visible();btn(p,'关闭').click();nav(p,'目标与计划');assert btn(p,'创建行动计划').count()==0;assert '运营预算敏感计划' not in p.locator('main').inner_text();logout(c,p);print('PASS 销售总监：读取部门目标、保存复盘并刷新回读')
        for role,title,value,evidence in [('lead','改善销售一组客户跟进','79','组长核验记录'),('member','完成本人客户回访','94','员工回访台账')]:
            c,p=login(role);row=local(p,title);btn(row,'填报指标').click();p.get_by_label('观测值').fill(value);p.get_by_label('证据来源').fill(evidence);save(p);p.reload();expect(local(p,title)).to_contain_text(evidence);btn(local(p,title),'查看详情').click();expect(p.get_by_role('dialog')).to_contain_text(evidence);btn(p,'关闭').click()
            assert scalar("select count(*) from metric_observation where decimal_value=? and evidence_ref=?",value,evidence)==1
            if role=='member':
                assert btn(row,'关联指标').count()==0
                assert btn(local(p,'改善销售一组客户跟进'),'填报指标').count()==0 and btn(p,'记录复盘').count()==0
                btn(local(p,title),'查看详情').click();entry=p.get_by_role('dialog').locator('article').filter(has_text=evidence);btn(entry,'更正').click();p.get_by_label('观测值').fill('95');p.get_by_label('证据来源').fill('员工回访台账（复核）');save(p);p.reload();expect(local(p,title)).to_contain_text('95');assert scalar("select count(*) from metric_observation where decimal_value='95' and supersedes_id is not null")==1
                p.set_viewport_size({'width':390,'height':844});assert p.evaluate('document.documentElement.scrollWidth===innerWidth')
            logout(c,p);print('PASS',role,'指标填报、证据、快照、刷新及范围限制')
        c,p=login('admin');nav(p,'目标与计划');btn(p,'发布历史').click();btn(p,'发布战略规划').click();p.get_by_label('发布说明').fill('验收基线');save(p);btn(p,'回放').click();expect(p.get_by_role('dialog')).to_contain_text('验收行动计划修订');btn(p,'关闭').click();logout(c,p)
        c,p=login('admin');nav(p,'指标');btn(p,'创建指标').click()
        p.get_by_label('指标编码').fill('QA_COST');p.get_by_label('指标名称').fill('验收成本');p.get_by_label('计算口径').fill('按月核算成本');p.get_by_label('达标方向').select_option('down');save(p)
        metric=p.locator('.metric-row').filter(has_text='QA_COST')
        metric.locator('summary').click();btn(metric,'关联目标（0）').click()
        picker=p.get_by_label('选择未关联的目标');picker.select_option(label='验收销售目标 · 销售团队');btn(p,'设置关联').click()
        binding=p.locator('.binding').last;binding.get_by_label('基准值').fill('30');binding.get_by_label('目标值').fill('20');binding.get_by_label('必达指标').uncheck();save(p)
        metric.locator('summary').click();btn(metric,'编辑口径').click();p.get_by_label('指标名称').fill('验收成本新版');save(p);p.reload();nav(p,'指标')
        metric.locator('summary').click();btn(metric,'关联目标（1）').click();dlg=p.get_by_role('dialog');expect(dlg).to_contain_text('验收销售目标');expect(dlg).to_contain_text('V1 · ≤ 20% · 参考')
        btn(dlg,'管理关联').click();btn(p.locator('.binding').last,'移除指标').click();save(p);metric.locator('summary').click();expect(btn(metric,'关联目标（0）')).to_be_visible()
        nav(p,'首页');btn(local(p,'验收销售目标'),'关联指标').click();expect(p.locator('.binding')).to_have_count(1);btn(p,'取消').click();logout(c,p)
        print('PASS 指标关联：反向添加、历史口径追踪、解除关联并保留其他指标')
        c,p=login('admin');nav(p,'目标与计划')
        btn(p,'查看计划：验收行动计划修订').click();drawer=p.get_by_role('dialog')
        assert btn(drawer,'删除计划').count()==0
        btn(drawer,'作废计划').click();expect(drawer.get_by_role('group',name='作废确认')).to_contain_text('验收行动计划修订')
        btn(drawer,'取消').click();expect(btn(drawer,'作废计划')).to_be_visible()
        btn(drawer,'作废计划').click();btn(drawer,'确认作废').click();expect(btn(p,'查看计划：验收行动计划修订')).to_have_count(0)
        panel=local(p,'验收战略领域');btn(panel,'创建目标').click();p.get_by_label('目标名称').fill('临时草稿');p.get_by_label('目标说明').fill('验证确认操作');save(p)
        btn(panel,'临时草稿').click();btn(drawer,'删除目标').click();btn(drawer,'取消').click()
        btn(drawer,'删除目标').click();btn(drawer,'确认删除').click();expect(btn(panel,'临时草稿')).to_have_count(0)
        logout(c,p);print('PASS 目标删除与计划作废：二次确认、取消不写入、确认后移出工作树')
        assert not failures and not logs,(failures,logs)
        assert db.execute('pragma foreign_key_check').fetchall()==[] and scalar('pragma integrity_check')=='ok'
        print('PASS 历史发布回放、SQLite 外键与完整性；浏览器异常：',failures,'控制台：',set(logs))
        browser.close();db.close()
    with service(folder,port) as url:
        db=sqlite3.connect(Path(folder)/'acceptance.sqlite');assert db.execute('select count(*) from app_user').fetchone()[0]==5;assert db.execute('select count(*) from strategy_map_version').fetchone()[0]==1;db.close();print('PASS 重启后五账号唯一、发布版本仍存在')
if __name__=='__main__':
    with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
    with tempfile.TemporaryDirectory() as folder:test(folder,port)
