import type { Decision, Edition } from '../schema.js';
import { reviewLog } from '../review/decisions.js';
import { object, only, integer } from '../io/shape.js';

function initialValue(edition:Edition, review:Decision){
  const turn=edition.turns.find(row=>row.id===review.turn);
  const mention=turn?.mentions.find(row=>row.id===review.mention);
  const claim=turn?.claims.find(row=>row.mention===review.mention);
  switch(review.operation){
    case 'attribution': return claim?.attributedTo ?? 'unresolved';
    case 'assertion': return claim?.assertion;
    case 'bind': return mention?.sense;
    case 'exclude': return 'no';
  }
}

function statistics(revisions:Decision[], edition:Edition){
  const byId=new Map<string,Decision>();
  const people=new Map<string,{reviewer:string;entries:number;overturned:number;inForce:number}>();
  const overturned=new Set(revisions.flatMap(row=>row.supersedes?[row.supersedes]:[]));
  const rows=[];
  for(const row of revisions){
    const prev=row.supersedes && byId.get(row.supersedes);
    const old=prev ? prev.value : initialValue(edition,row);
    const state=people.get(row.reviewer) ?? {reviewer:row.reviewer,entries:0,overturned:0,inForce:0};
    state.entries++;
    const current=!overturned.has(row.id);
    if(current) state.inForce++;
    else state.overturned++;
    people.set(row.reviewer,state);
    byId.set(row.id,row);
    rows.push({id:row.id,turn:row.turn,mention:row.mention,span:row.span,operation:row.operation,
      from:old,to:row.value,changed:row.value!==old,current,reviewer:row.reviewer,reason:row.reason});
  }
  return {rows,people:[...people.values()].sort((a,b)=>b.entries-a.entries || a.reviewer.localeCompare(b.reviewer,'zh'))};
}

export function reviewReport(edition:Edition,raw:unknown[],options:unknown={}){
  const config=object(options,'复核报告参数');
  only(config,['start','size']);
  const start=config.start===undefined?0:integer(config.start,0,20000,'起始项');
  const size=config.size===undefined?100:integer(config.size,1,200,'页大小');
  const log=reviewLog(raw,edition);
  const report=statistics(log.events,edition);
  const overrides=report.rows.filter(row=>row.changed);
  const ambiguous=edition.turns.reduce((sum,turn)=>sum+turn.mentions.filter(row=>!row.sense).length,0);
  const recoveries=new Set(overrides.filter(row=>row.current && row.operation==='bind' && row.from===undefined)
    .map(row=>row.turn+'/'+row.mention));
  return {edition:edition.fingerprint,start,size,total:report.rows.length,
    overrides:overrides.length,initialUnresolved:ambiguous,resolvedByReview:recoveries.size,
    reviewers:report.people,rows:report.rows.slice(start,start+size),
    next:start+size<report.rows.length?start+size:undefined};
}
