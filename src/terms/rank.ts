import type { Match, Mention, Reason, ScoredSense, Sense, Span } from '../schema.js';
import type { Clause } from '../text/clauses.js';
import { exactOccurrences, normalized } from '../text/projection.js';

function distance(a:Span,b:Span):number {
  return Math.max(0,a.start-b.end,b.start-a.end);
}

function nearest(expressions:string[], clause:Span, occurrence:Span, sign:number):Reason[] {
  const seen=new Set<string>();
  const evidence:Reason[]=[];
  for(const expression of expressions){
    const key=normalized(expression);
    if(seen.has(key)) continue;
    seen.add(key);
    const best=exactOccurrences(clause.text,expression,clause.start)
      .filter(cue=>cue.end<=occurrence.start || cue.start>=occurrence.end)
      .sort((a,b)=>distance(a,occurrence)-distance(b,occurrence) || a.start-b.start)[0];
    if(!best) continue;
    const gap=distance(best,occurrence);
    if(gap>36) continue;
    evidence.push({cue:best,source:'near',delta:sign*(gap<=8?4:gap<=18?3:1)});
  }
  return evidence.sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta) || a.cue.start-b.cue.start).slice(0,3);
}

function score(sense:Sense, match:Match, clause:Clause, collection:string, sameSentence:Clause[]):ScoredSense {
  const near=[...nearest(sense.positive,clause,match.form,1),...nearest(sense.negative,clause,match.form,-1)];
  const across:Reason[]=[];
  if(!near.some(reason=>reason.delta>0)){
    for(const adjacent of sameSentence){
      if(adjacent.end>=clause.start || clause.start-adjacent.end>18) continue;
      const supported=nearest(sense.positive,adjacent,match.form,1).filter(reason=>reason.delta>0)[0];
      if(supported) across.push({...supported,source:'speaker-turn',delta:1});
    }
  }
  const reasons=[...near,...across.slice(-1)];
  const local=sense.collections.includes(collection)?2:0;
  return {id:sense.id,score:reasons.reduce((total,row)=>total+row.delta,local),reasons};
}

export function rankMention(match:Match, clauses:Clause[], vocabulary:Map<string,Sense>, collection:string, id:string):Mention {
  const clause=clauses.find(row=>row.start<=match.form.start && row.end>=match.form.end) ??
    {...match.form,sentence:-1,mood:'plain' as const};
  const neighbors=clauses.filter(row=>row.sentence===clause.sentence);
  const ranked=match.candidates.flatMap(key=>{
    const sense=vocabulary.get(key);
    return sense?[score(sense,match,clause,collection,neighbors)]:[];
  }).sort((a,b)=>b.score-a.score || a.id.localeCompare(b.id));
  const best=ranked[0];
  const runner=ranked[1];
  const common={...match,id,ranked,clause:{start:clause.start,end:clause.end,text:clause.text}};
  if(!best || (best.score<0 && !runner) || (runner && best.score<0 && runner.score<0)){
    return {...common,status:'unattested'};
  }
  if(runner && (best.score<2 || best.score-runner.score<2)){
    return {...common,status:'ambiguous'};
  }
  return {...common,status:'resolved',sense:best.id};
}
