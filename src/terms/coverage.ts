import type { Edition, Glossary, Mention } from '../schema.js';
import { normalized } from '../text/projection.js';
import { expect, integer, object, only } from '../io/shape.js';

interface Cell {
  sense:string;
  candidates:number;
  resolved:number;
  uncertain:number;
  witnesses:Array<{source:string;turn:string;form:string;start:number;score:number}>;
}

function smallSample(proposals:Cell['witnesses'], amount:number){
  proposals.sort((a,b)=>b.score-a.score || a.source.localeCompare(b.source) || a.start-b.start);
  const result=[];
  const seen=new Set<string>();
  for(const row of proposals){
    if(seen.has(row.source)) continue;
    seen.add(row.source);
    result.push(row);
    if(result.length===amount) break;
  }
  return result;
}

function measure(glossary:Glossary){
  return new Map(glossary.senses.map(sense=>[sense.id,{
    sense:sense.id,candidates:0,resolved:0,uncertain:0,witnesses:[],
  } as Cell]));
}

function observe(table:Map<string,Cell>,mention:Mention,source:string,turn:string){
  for(const candidate of mention.ranked){
    const bucket=table.get(candidate.id);
    if(!bucket) continue;
    bucket.candidates++;
    if(mention.sense===candidate.id){
      bucket.resolved++;
      bucket.witnesses.push({source,turn,form:mention.form.text,start:mention.form.start,score:candidate.score});
    }else if(mention.status==='ambiguous'){
      bucket.uncertain++;
    }
  }
}

export function coverage(editions:Edition[],vocabulary:Glossary,raw:unknown={}){
  const input=object(raw,'词表覆盖范围');
  only(input,['min','sample','onlyContested']);
  const min=input.min===undefined?0:integer(input.min,0,100000,'最少出现次数');
  const sample=input.sample===undefined?3:integer(input.sample,1,20,'样例资料数');
  expect(input.onlyContested===undefined || typeof input.onlyContested==='boolean','coverage_flag','争议选项无效');
  const groups=new Map<string,Map<string,Cell>>();
  const vocabularyForms=new Map(vocabulary.senses.map(row=>[row.id,new Set(row.forms.map(normalized))]));
  for(const edition of editions){
    const group=groups.get(edition.source.collection) ?? measure(vocabulary);
    for(const turn of edition.turns){
      for(const mention of turn.mentions) observe(group,mention,edition.source.id,turn.id);
    }
    groups.set(edition.source.collection,group);
  }
  return {version:vocabulary.version,collections:[...groups].sort(([a],[b])=>a.localeCompare(b)).map(([group,senses])=>{
    const rows=[...senses.values()].filter(row=>row.candidates>=min && (!input.onlyContested || row.uncertain>0));
    return {group,rows:rows.map(row=>({...row,witnesses:smallSample(row.witnesses,sample),
      formsNotResolved:[...(vocabularyForms.get(row.sense) ?? [])].filter(form=>!row.witnesses.some(w=>normalized(w.form)===form)).sort()}))};
  })};
}
