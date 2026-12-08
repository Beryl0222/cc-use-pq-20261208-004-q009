import type { Edition, EffectiveClaim } from '../schema.js';
import { reviewedClaims } from '../review/cited.js';
import { buildIndex } from '../retrieval/index.js';
import { search } from '../retrieval/search.js';
import { gold, type GoldMention, type GoldQuery } from './gold.js';

function ratio(count:number,total:number) {
  return total===0?null:count/total;
}

function f1(p:number|null,r:number|null) {
  if(p===null || r===null) return null;
  return p+r>0 ? 2*p*r/(p+r) : 0;
}

function mentionKey(turn:string,span:{start:number;end:number}){
  return turn+'/'+span.start+'/'+span.end;
}

function scoreRows(rows:GoldMention[], predictions:Map<string,EffectiveClaim[]>){
  const expected=new Map(rows.map(row=>[mentionKey(row.turn,row.span),row]));
  let tp=0,fp=0,fn=0;
  const issues=[];
  const sense={correct:0,total:0};
  const mode={correct:0,total:0};
  const voice={correct:0,total:0};
  const predictionsByKey=new Map<string,EffectiveClaim>();
  for(const [turn,claims] of predictions){
    for(const claim of claims){
      const key=mentionKey(turn,claim.term);
      predictionsByKey.set(key,claim);
      if(expected.get(key)?.outcome==='tag') tp++;
      else {
        fp++;
        issues.push({turn,term:claim.term,type:expected.has(key)?'ignored_prediction':'extra_prediction'});
      }
    }
  }
  for(const [key,row] of expected){
    if(row.outcome!=='tag') continue;
    const guessed=predictionsByKey.get(key);
    if(!guessed){fn++;issues.push({turn:row.turn,term:row.span,type:'missing_prediction'});}
    const comparisons=[
      {target:row.sense, actual:guessed?.sense, counter:sense, label:'sense'},
      {target:row.mode, actual:guessed?.assertion,counter:mode,label:'assertion'},
      {target:row.voice,actual:guessed?.attributedTo,counter:voice,label:'voice'},
    ];
    for(const item of comparisons){
      if(item.target===undefined) continue;
      item.counter.total++;
      if(item.target===item.actual) item.counter.correct++;
      else issues.push({turn:row.turn,term:row.span,type:item.label,expected:item.target,actual:item.actual});
    }
  }
  const precision=ratio(tp,tp+fp),recall=ratio(tp,tp+fn);
  return {detection:{tp,fp,fn,precision,recall,f1:f1(precision,recall)},
    sense:{...sense,accuracy:ratio(sense.correct,sense.total)},assertion:{...mode,accuracy:ratio(mode.correct,mode.total)},
    voice:{...voice,accuracy:ratio(voice.correct,voice.total)},issues};
}

function queryRow(index:ReturnType<typeof buildIndex>, test:GoldQuery) {
  const displayed=search(index,test.input).results.map(row=>row.key);
  const hits=displayed.filter(row=>test.expected.includes(row));
  const leak=displayed.filter(row=>test.forbid.includes(row));
  const first=displayed.findIndex(row=>test.expected.includes(row));
  const reciprocal=test.expected.length?(first<0?0:1/(first+1)):null;
  return {id:test.id,slice:test.slice,shown:displayed,hits,leak,recall:ratio(hits.length,test.expected.length),reciprocal};
}

function bySlice(rows:Array<ReturnType<typeof queryRow>>){
  const slices=new Map<string,typeof rows>();
  for(const row of rows){
    const notes=slices.get(row.slice) ?? [];
    notes.push(row);
    slices.set(row.slice,notes);
  }
  return [...slices.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([slice,tests])=>{
    const tested=tests.flatMap(row=>row.reciprocal===null?[]:[row.reciprocal]);
    return {slice,tests:tests.length,mrr:ratio(tested.reduce((sum,item)=>sum+item,0),tested.length),
      leaks:tests.reduce((sum,row)=>sum+row.leak.length,0),misses:tested.filter(row=>row===0).length};
  });
}

export function metrics(edition:Edition,reviews:unknown[],raw:unknown){
  const rubric=gold(raw,edition);
  const index=buildIndex([edition],new Map([[edition.fingerprint,reviews]]));
  const claims=reviewedClaims(edition,reviews);
  const judgments=scoreRows(rubric.rows,claims);
  const retrieval=rubric.queries.map(test=>queryRow(index,test));
  return {edition:edition.fingerprint,index:index.fingerprint,judgments,retrieval,
    slices:bySlice(retrieval)};
}
