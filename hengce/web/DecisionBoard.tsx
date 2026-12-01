import React,{useState} from 'react';
import {measureCompletion} from './measure-completion';
import {shownMeasures, measurePeriod, targetText} from './GoalMeasures';
const paths={
  目标进展:'M3 4h7v6H3z M14 4h7v10h-7z M3 14h7v6H3z M14 18h7v2h-7z',
  目标与计划:'M3 7h7l2 2h9v11H3z M3 7V4h8l2 3',
  对齐:'M9 3h6v5H9z M3 16h6v5H3z M15 16h6v5h-6z M12 8v4 M6 16v-4h12v4',
  指标:'M3 20h18 M6 16v-5 M12 16V4 M18 16V8',
  团队:'M8 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M2 21v-2a6 6 0 0 1 12 0v2 M16 5a3 3 0 0 1 0 6 M17 15a5 5 0 0 1 5 5',
  平台管理:'M3 7h10 M17 7h4 M3 17h3 M10 17h11 M13 4v6h4V4z M6 14v6h4v-6z',
  check:'m4 12 5 5L20 6',clock:'M12 4a8 8 0 1 0 .1 0 M12 8v5l3 2',flag:'M5 21V4 M5 5c5-4 9 3 14-1v10c-5 4-9-3-14 1',
  search:'M10 3a7 7 0 1 0 .1 0 M15 15l6 6',scope:'M8 3H3v5 M16 3h5v5 M3 16v5h5 M21 16v5h-5 M8 12h8',
};
export const Icon=({name})=><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" strokeLinecap="round"><path d={paths[name]||paths.scope}/></svg>;
export const Logo=()=> <span className="hc-mark" aria-hidden="true"><i/><i/><i/><i/></span>;
const flags={all:'全部目标',unmet:'待达标',met:'已达标',unknown:'待确认 / 待填报'};
function gapText(metric,target,observation){
 if(observation?.value==null||observation.freshness!=='fresh')return '等待有效观测';
 const v=Number(observation.value),unit=metric?.unit==='%'?' 个百分点':` ${metric?.unit||''}`;
 if(metric?.direction==='milestone')return v===1?'里程碑已达成':'里程碑未达成';
 const gap=metric?.direction==='range'?Math.max(Number(target.lower)-v,v-Number(target.upper),0):metric?.direction==='down'?v-Number(target.target):Number(target.target)-v;
 if(!Number.isFinite(gap))return '';
 return gap>0?`距达标 ${Number(gap.toFixed(6))}${unit}`:'已达到目标';
}
export function DecisionBoard({d,goals,orgName,person,canWrite,show,manageBindings,observe,review,role}){
 const [filter,setFilter]=useState('all'),[q,search]=useState('');
 const snaps=new Map(d.progress.map(p=>[p.goalId,p.snapshot])),state=g=>snaps.get(g.id)?.status||'unknown',priority={unmet:0,unknown:1,met:2};
 const count=k=>goals.filter(g=>k==='all'||state(g)===k).length;
 let list=goals.filter(g=>(filter==='all'||state(g)===filter)&&[g.definition.name,orgName(g.definition.orgId),person(g.definition.ownerUserId)].join(' ').toLowerCase().includes(q.trim().toLowerCase())).sort((a,b)=>priority[state(a)]-priority[state(b)]||a.definition.periodEnd.localeCompare(b.definition.periodEnd));
 return <div className="decision-board"><div className="signal-grid">{[['all','目标进展','授权范围内'],['unmet','flag','优先查看差距'],['met','check','必达项均达标'],['unknown','clock','检查数据完整性']].map(([k,ic,caption])=><button key={k} className={'signal '+k} aria-pressed={k===filter} onClick={()=>setFilter(k)}><span className="signal-label">{k==='all'?'可见目标':flags[k]}<Icon name={ic}/></span><strong>{count(k)}</strong><small>{caption}</small></button>)}</div>
 <div className="register"><div><small className="eyebrow">目标清单</small><h2>{filter==='all'?'经营目标':flags[filter]} <span>{list.length}</span></h2></div><label className="query"><Icon name="search"/><input aria-label="搜索目标、团队或责任人" placeholder="搜索目标、团队或责任人" value={q} onChange={e=>search(e.target.value)}/></label></div>
 {list.map(g=>{let snap=snaps.get(g.id),status=state(g);return <section key={g.id} className={'panel goal-entry '+status}><div className="goal-ident"><div className="bar"><h3>{g.definition.name}</h3><mark className={'state '+status}>{snap?flags[status]:'待填报'}</mark></div><p>{orgName(g.definition.orgId)} <b>·</b> {person(g.definition.ownerUserId)} <b>·</b> {g.definition.periodStart} 至 {g.definition.periodEnd}</p></div>
 {g.definition.targets.map(t=>{
   let m=d.context.metricVersions.find(m=>m.versionId===t.metricVersionId),
     v=shownMeasures(d.progress.find(p=>p.goalId===g.id)).find(m=>m.metricVersionId===t.metricVersionId),
     completion=measureCompletion(m,t,v);
   return <div className="measure-line" key={t.metricVersionId}>
     <div><small>{v?.isFallback?'最近有数据':'当前观测'}</small><strong>{v?.value??'—'}<em>{m?.unit}</em></strong><small>{measurePeriod(v)}</small></div>
     <div className="goal-track"><div><span>{m?.name||'历史指标'} · V{m?.versionNo}</span><b>目标 {targetText(m,t)}</b></div>
       <div className="track"><i style={{width:completion.width+'%'}}/></div><small>{completion.label} · {v?.isFallback?'本期待填报':gapText(m,t,v)}</small></div>
     <div className="source"><small>依据与口径</small><span>{m?.definition}</span><small>{m?.cadence} · {m?.type==='calculated'?'自动计算':'手工填报'} · {({fresh:'有效',stale:'已过期',missing:'待填报'})[v?.freshness]||'待填报'}</small><span>证据：{v?.evidenceRef||'暂无'}</span></div>
   </div>;
 })}
 {!g.definition.targets.length&&<p>尚未关联指标，暂不能填报。</p>}
 <footer><button onClick={()=>show(g)}>查看详情</button>{role==="admin"&&<button onClick={()=>manageBindings(g)}>关联指标</button>}{g.definition.targets.some(t=>d.context.metricVersions.find(m=>m.versionId===t.metricVersionId)?.canWrite)&&<button className="update-action" onClick={()=>observe(g)}>填报指标</button>}{canWrite(g)&&role!=='member'&&<button onClick={()=>review(g)}>记录复盘</button>}</footer></section>})}
 {!list.length&&<div className="empty-state"><Icon name="scope"/><h3>没有匹配的目标</h3><p>可以切换状态或清除搜索条件。</p><button onClick={()=>{search('');setFilter('all')}}>显示全部目标</button></div>}</div>
}
