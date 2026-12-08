import type { Edition, Glossary, Sense } from '../schema.js';
import { digest } from '../io/files.js';
import { id, object, only } from '../io/shape.js';
import { normalized } from '../text/projection.js';

interface Family {
  canonical:string;
  senses:string[];
  spellings:string[];
  collections:string[];
}
function families(vocab:Glossary){
  const byForm=new Map<string,Family>();
  for(const sense of vocab.senses){
    for(const label of sense.forms){
      const key=normalized(label);
      const family=byForm.get(key) ?? {canonical:key,senses:[],spellings:[],collections:[]};
      if(!family.senses.includes(sense.id)) family.senses.push(sense.id);
      if(!family.spellings.includes(label)) family.spellings.push(label);
      for(const collection of sense.collections){
        if(!family.collections.includes(collection)) family.collections.push(collection);
      }
      byForm.set(key,family);
    }
  }
  return byForm;
}

function scope(a:Sense,b:Sense) {
  if(!a.collections.length || !b.collections.length) return 'any';
  const together=a.collections.filter(value=>b.collections.includes(value));
  return together.length?together:'separate';
}

export function inspectGlossary(vocab:Glossary, editions:Edition[], raw:unknown={}){
  const query=object(raw,'词表体检筛选');
  only(query,['collection','kind']);
  const collection=query.collection===undefined?undefined:id(query.collection,'资料组');
  const filter=query.kind===undefined?undefined:id(query.kind,'词类');
  const index=new Map(vocab.senses.map(sense=>[sense.id,sense]));
  const frequency=new Map<string,{resolved:number;ambiguous:number;unattested:number;documents:Set<string>}>();
  for(const edition of editions){
    if(collection && edition.source.collection!==collection) continue;
    for(const turn of edition.turns){
      for(const row of turn.mentions){
        const record=frequency.get(row.norm) ?? {resolved:0,ambiguous:0,unattested:0,documents:new Set<string>()};
        record[row.status]++;
        record.documents.add(edition.source.id);
        frequency.set(row.norm,record);
      }
    }
  }
  const groups=[];
  for(const family of families(vocab).values()){
    const senses=family.senses.flatMap(id=>{
      const sense=index.get(id);
      if(!sense || (filter && sense.kind!==filter)) return [];
      if(collection && sense.collections.length && !sense.collections.includes(collection)) return [];
      return [sense];
    });
    if(!senses.length) continue;
    const ties=[];
    for(let i=0;i<senses.length;i++){
      const a=senses[i];
      if(!a) continue;
      for(const b of senses.slice(i+1)){
        const overlap=a.positive.map(normalized).filter(word=>b.positive.map(normalized).includes(word));
        ties.push({a:a.id,b:b.id,sharedCue:overlap,scope:scope(a,b)});
      }
    }
    const counts=frequency.get(family.canonical);
    groups.push({form:family.canonical, variants:family.spellings.sort(), senses:senses.map(row=>row.id).sort(),
      ties,observed:{resolved:counts?.resolved ?? 0,ambiguous:counts?.ambiguous ?? 0,
        unattested:counts?.unattested ?? 0,documents:counts?.documents.size ?? 0}});
  }
  groups.sort((a,b)=>b.observed.ambiguous-a.observed.ambiguous || a.form.localeCompare(b.form,'zh'));
  return {version:vocab.version,digest:digest(vocab),collection,groups};
}
