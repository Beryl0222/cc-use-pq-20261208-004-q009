import type { Assertion, Span } from '../schema.js';
import { clauses, type Clause } from '../text/clauses.js';
import { exactOccurrences, normalized } from '../text/projection.js';
import type { Voice } from './voice.js';

const negation=['并没有','不是','没有','并非','不能','未用','不用','没用','不做','未见','不叫'];
const uncertainty=['可能','没准','大概','也许','说不准','不确定','不清楚','尚未证实','疑似'];
const contrast=['但是','不过','可是','而是','只是','然而','而非'];

interface Candidate {
  cue:Span;
  kind:Assertion;
  gap:number;
}

function scopeFor(body:string,target:Span,comment:Clause, voice:Voice) {
  const outer=voice.scope ?? comment;
  const local=clauses(outer.text).filter(row=>row.start+outer.start<=target.start && row.end+outer.start>=target.end);
  const inner=local[0];
  const start=inner ? inner.start+outer.start : outer.start;
  const end=inner ? inner.end+outer.start : outer.end;
  return {start,end,text:body.slice(start,end),mood:voice.scope ? inner?.mood : comment.mood};
}

function candidates(body:string, scope:Span, term:Span, words:string[], kind:Assertion):Candidate[] {
  const found:Candidate[]=[];
  for(const key of words){
    for(const cue of exactOccurrences(scope.text,key,scope.start)){
      if(cue.end>term.start) continue;
      const gap=term.start-cue.end;
      const rest=normalized(body.slice(cue.end,term.start));
      if(gap>24 || contrast.some(piece=>rest.includes(piece))) continue;
      if(kind==='denied' && /^(只|仅|但|一定|完全确定)/u.test(rest)) continue;
      found.push({cue,kind,gap});
    }
  }
  return found;
}

export function assertionFor(body:string, term:Span, clause:Clause, voice:Voice):{assertion:Assertion;cue?:Span;context:Span} {
  const {mood,...context}=scopeFor(body,term,clause,voice);
  const wording=normalized(context.text);
  if(mood==='question' || /(?:吗|么|如何|呢)$/u.test(wording) || /^(?:是不是|是否|有没有)/u.test(wording)){
    return {assertion:'question',context};
  }
  const uncertain=candidates(body,context,term,uncertainty,'uncertain');
  const denied=candidates(body,context,term,negation,'denied');
  const ordered=[...uncertain,...denied].sort((a,b)=>a.gap-b.gap || b.cue.text.length-a.cue.text.length);
  const best=ordered[0];
  const caution=uncertain.find(row=>row.gap<=(best?.gap ?? 0)+10);
  if(caution) return {assertion:'uncertain',cue:caution.cue,context};
  if(best) return {assertion:best.kind,cue:best.cue,context};
  const tail=normalized(body.slice(term.end,context.end));
  const uncertainTail=uncertainty.find(word=>tail.startsWith(word));
  const cue=uncertainTail?exactOccurrences(body.slice(term.end,context.end),uncertainTail,term.end)[0]:undefined;
  return {assertion:cue?'uncertain':'affirmed',cue,context};
}
