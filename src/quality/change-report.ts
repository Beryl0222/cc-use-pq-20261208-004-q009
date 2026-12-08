import type { Edition } from '../schema.js';
import { expect, id, list, object, only, unique } from '../io/shape.js';
import { compare } from '../pipeline/compare.js';
import { reviewedClaims } from '../review/cited.js';
import { relationSummary } from '../discourse/relations.js';
import { reviewQueue } from '../review/decisions.js';

function summarize(edition:Edition, review:unknown[]){
  const claims=reviewedClaims(edition,review);
  const bySense=new Map<string,{affirmed:number;denied:number;question:number;uncertain:number;reported:number}>();
  for(const row of [...claims.values()].flat()){
    const key=row.sense ?? 'unresolved';
    const counts=bySense.get(key) ?? {affirmed:0,denied:0,question:0,uncertain:0,reported:0};
    counts[row.assertion]++;
    if(row.attribution==='reported') counts.reported++;
    bySense.set(key,counts);
  }
  const graph=relationSummary(edition,claims);
  const edges=new Map(graph.relations.map(item=>[
    item.relation+'/'+item.head+'/'+item.tail,item.evidence.length,
  ]));
  return {bySense,edges,queue:reviewQueue(edition,review)};
}

function trace(before:ReturnType<typeof summarize>,after:ReturnType<typeof summarize>){
  const keys=new Set([...before.bySense.keys(),...after.bySense.keys()]);
  const field=['affirmed','denied','question','uncertain','reported'] as const;
  const senses=[...keys].sort().flatMap(id=>{
    const a=before.bySense.get(id);
    const b=after.bySense.get(id);
    const deltas=field.map(name=>({item:name,before:a?.[name] ?? 0,after:b?.[name] ?? 0}))
      .filter(change=>change.before!==change.after);
    return deltas.length?[{id,deltas}]:[];
  });
  const edgeKeys=[...new Set([...before.edges.keys(),...after.edges.keys()])].sort();
  const edges=edgeKeys.map(id=>({id,from:before.edges.get(id) ?? 0,to:after.edges.get(id) ?? 0}))
    .filter(change=>change.from!==change.to);
  return {senses,edges,unresolvedBefore:before.queue.length,unresolvedAfter:after.queue.length};
}

export function changeReport(a:Edition,b:Edition,input:unknown){
  const row=object(input,'版本复查');
  only(row,['before','after','focus','ignore']);
  expect(a.source.id===b.source.id,'different_sources','请比较同一份资料的处理版');
  const old=list(row.before ?? [],'旧版复核',20000);
  const current=list(row.after ?? [],'新版复核',20000);
  const focus=unique(list(row.focus ?? [],'关心义项',100).map(x=>id(x,'义项')),x=>x,'义项');
  const ignored=unique(list(row.ignore ?? [],'略过发言',100).map(x=>id(x,'发言')),x=>x,'发言');
  const difference=compare(a,b);
  const evidence=trace(summarize(a,old),summarize(b,current));
  const inFocus=(sense:string|undefined)=>!focus.length || (sense!==undefined && focus.includes(sense));
  const changed=difference.changed.filter(row=>!ignored.includes(row.old.turn) &&
    (inFocus(row.old.sense) || inFocus(row.new.sense)));
  const unresolved=difference.pending.filter(row=>!ignored.includes(row.old.turn) && inFocus(row.old.sense));
  const added=difference.added.filter(row=>!ignored.includes(row.turn) && inFocus(row.sense));
  return {from:a.fingerprint,to:b.fingerprint,changed,unresolved,added,
    stable:difference.preserved.length,bySense:evidence.senses.filter(row=>inFocus(row.id)),
    byEdge:evidence.edges.filter(row=>!focus.length || row.id.split('/').some(id=>focus.includes(id))),
    queue:{before:evidence.unresolvedBefore,after:evidence.unresolvedAfter}};
}
