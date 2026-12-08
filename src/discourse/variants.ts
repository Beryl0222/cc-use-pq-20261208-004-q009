import type { Edition, Mention } from '../schema.js';
import { expect, id, list, object, only, unique } from '../io/shape.js';
import { normalized } from '../text/projection.js';

function use(turn:string,speaker:string,mention:Mention){
  return {turn,speaker,form:mention.form,context:mention.clause,
    priority:mention.ranked.map(row=>({sense:row.id,score:row.score,span:row.reasons.map(reason=>reason.cue)})),
    sense:mention.sense,status:mention.status};
}
type Use=ReturnType<typeof use>;

export function termCases(editions:Edition[], raw:unknown) {
  const data=object(raw,'对读条件');
  only(data,['form','collections','senses']);
  expect(typeof data.form==='string' && normalized(data.form).length>0 && data.form.length<=80,'case_form','词形无效');
  const form=normalized(data.form);
  const filter=(value:unknown,name:string)=>value===undefined?[]:
    unique(list(value,name,80).map(row=>id(row,name)),item=>item,name);
  const collections=filter(data.collections,'资料组');
  const senses=filter(data.senses,'义项');
  const counts=new Map<string,number>();
  const groups:Array<{source:string;edition:string;collection:string;sample:Use[]}>= [];
  for(const edition of editions){
    if(collections.length && !collections.includes(edition.source.collection)) continue;
    const sample=[];
    for(const turn of edition.turns){
      const matters=turn.mentions.filter(mention=>mention.norm===form &&
        (!senses.length || mention.candidates.some(sense=>senses.includes(sense))));
      for(const match of matters){
        sample.push(use(turn.id,turn.speaker,match));
        const key=match.sense ?? match.status;
        counts.set(key,(counts.get(key) ?? 0)+1);
      }
    }
    if(sample.length) groups.push({source:edition.source.id,edition:edition.fingerprint,collection:edition.source.collection,sample});
  }
  const totals=[...counts.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([key,count])=>({key,count}));
  const uneven=groups.length>1 && groups.some(row=>{
    const here=new Set(row.sample.map(item=>item.sense).filter(Boolean));
    return groups.some(other=>row.source!==other.source &&
      other.sample.some(item=>item.sense && !here.has(item.sense)));
  });
  return {form,groups,totals,meaningSpread:uneven};
}
