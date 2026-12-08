import type { SearchIndex } from './index.js';
import { search } from './search.js';
import { expect, integer, list, object, only } from '../io/shape.js';

type Hit=ReturnType<typeof search>['results'][number];
type Mode='affirmed'|'denied';
interface Bucket {
  sense:string;
  mode:Mode;
  candidates:Hit[];
  chosen:Hit[];
}

function titled(hit:Hit){
  return {key:hit.key,source:hit.source,turn:hit.turn,edition:hit.edition,
    form:hit.term,context:hit.context,voice:hit.attributedTo,speaker:hit.speaker,
    mode:hit.assertion,attribution:hit.attribution,score:hit.score};
}

function group(positive:Hit[],negative:Hit[]){
  const result=new Map<string,Bucket>();
  for(const [mode,rows] of [['affirmed',positive],['denied',negative]] as const){
    for(const hit of rows){
      if(!hit.sense) continue;
      const identity=hit.sense+'/'+mode;
      const bucket=result.get(identity) ?? {sense:hit.sense,mode,candidates:[],chosen:[]};
      bucket.candidates.push(hit);
      result.set(identity,bucket);
    }
  }
  return [...result.values()].sort((a,b)=>a.sense.localeCompare(b.sense) || a.mode.localeCompare(b.mode));
}

function closest(candidates:Hit[], voices:Set<string>, sources:Set<string>, seen:Set<string>, strict:boolean) {
  let best:Hit|undefined;
  let score=-Infinity;
  for(const hit of candidates){
    if(!hit.attributedTo || seen.has(hit.key)) continue;
    const repeated=voices.has(hit.attributedTo);
    if(strict && repeated) continue;
    const novelty=Number(!sources.has(hit.source))*.7+Number(!repeated)*1.25;
    const quality=hit.score+novelty+(hit.attribution==='self'?.6:0);
    if(quality>score){best=hit;score=quality;}
  }
  return best;
}

function choose(buckets:Bucket[],limit:number,distinctVoices:boolean){
  const seen=new Set<string>();
  const voices=new Set<string>();
  const sources=new Set<string>();
  let count=0;
  while(count<limit){
    let changed=false;
    for(const bucket of buckets){
      const row=closest(bucket.candidates,voices,sources,seen,distinctVoices);
      if(!row) continue;
      bucket.chosen.push(row);
      seen.add(row.key);
      if(row.attributedTo) voices.add(row.attributedTo);
      sources.add(row.source);
      changed=true;
      if(++count>=limit) break;
    }
    if(!changed) break;
  }
  return {voices,sources,count};
}

export function evidenceBoard(index:SearchIndex,raw:unknown){
  const options=object(raw,'证据对读条件');
  only(options,['query','max','distinctVoices','focus']);
  const query=typeof options.query==='string'?{caption:options.query}:object(options.query,'检索项');
  const focus=options.focus===undefined?[]:list(options.focus,'限定资料组',35)
    .map(row=>{
      expect(typeof row==='string','board_collection','资料组编号无效');
      return row;
    });
  expect(options.distinctVoices===undefined || typeof options.distinctVoices==='boolean','board_voices','去重选项无效');
  const distinct=options.distinctVoices!==false;
  const limit=options.max===undefined?10:integer(options.max,1,100,'最大样本数');
  const searchFor=(mode:Mode)=>{
    const input={...query,modes:[mode],max:100};
    if(!focus.length) return search(index,input).results;
    const base=Array.isArray(query.collections)?query.collections:focus;
    const within=focus.filter(row=>base.includes(row));
    return within.length?search(index,{...input,collections:within}).results:[];
  };
  const yes=searchFor('affirmed');
  const no=searchFor('denied');
  const buckets=group(yes,no);
  const picked=choose(buckets,limit,distinct);
  const ownership=new Map<string,Set<Mode>>();
  for(const row of buckets){
    const logged=ownership.get(row.sense) ?? new Set();
    logged.add(row.mode);
    ownership.set(row.sense,logged);
  }
  return {index:index.fingerprint,count:picked.count,voices:[...picked.voices].sort(),sources:[...picked.sources].sort(),
    contrasting:[...ownership].filter(([,modes])=>modes.size>1).map(([id])=>id).sort(),
    groups:buckets.map(row=>({sense:row.sense,mode:row.mode,total:row.candidates.length,items:row.chosen.map(titled)}))};
}
