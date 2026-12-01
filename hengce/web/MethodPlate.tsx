import React,{useState} from 'react';
const levels=[
 ['公司战略规划','确定公司规划的范围，发布时保留整棵战略树。'],
 ['领域','将同一经营方向的目标放在一起。'],
 ['目标','指定责任人、衡量指标和目标周期。'],
 ['行动计划','选择所属团队和责任人，按需绑定 SOP 版本。']
];
export function MethodPlate(){
 const [active,setActive]=useState(2);
 return <section className="method-plate" aria-label="战略规划层级示意"><div className="plate-cap"><span>战略规划层级</span><span>01 — 04</span></div>
 <div className="plate-map">{levels.map(([name],i)=><button style={{'--n':i} as React.CSSProperties} type="button" key={name} onClick={()=>setActive(i)} aria-pressed={active===i}><span className="node-no">0{i+1}</span><strong>{name}</strong><span aria-hidden="true" className="node-glyph">{['▦','⊞','◎','≡'][i]}</span></button>)}</div>
 <div className="plate-note" aria-live="polite"><span>0{active+1} / 04</span><div key={active}><b>{levels[active][0]}</b><p>{levels[active][1]}</p></div></div></section>
}
