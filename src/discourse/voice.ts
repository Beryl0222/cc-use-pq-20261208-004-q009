import type { Attribution, Span, Turn } from '../schema.js';
import { quotations, type Quotation } from '../text/clauses.js';
import { exactOccurrences } from '../text/projection.js';

export interface Voice {
  attribution: Attribution;
  attributedTo?: string;
  link?: Span;
  scope?: Quotation;
}

const verbs=['说','提到','解释','回忆','补充','强调','认为'];
const neutralPrefixes=['据','按','听'];
const pronouns=['他','她','他们','师傅','老师','长辈'];

function introducer(body:string,names:string[],open:number,lower:number) {
  const prefix=body.slice(lower,open);
  const tail=prefix.match(/[^，。；！？!?\n,;]*$/u)?.[0] ?? '';
  const offset=open-tail.length;
  const possibilities=[...names,...pronouns];
  for(const verb of verbs){
    for(const name of possibilities){
      const patterns=[name+verb,...neutralPrefixes.map(start=>start+name+verb)];
      for(const pattern of patterns){
        const witness=exactOccurrences(tail,pattern,offset).at(-1);
        if(witness && /^[:：\s]*$/u.test(body.slice(witness.end,open))){
          const identified=names.includes(name);
          return {name:identified?name:undefined,witness};
        }
      }
    }
  }
  return undefined;
}

export function voiceFor(turn:Turn, term:Span, names:string[]):Voice {
  const nested=quotations(turn.body).filter(row=>row.start<=term.start && term.end<=row.end)
    .sort((a,b)=>b.depth-a.depth);
  const scope=nested[0];
  if(!scope) return {attribution:'self',attributedTo:turn.speaker};
  if(!scope.closed) return {attribution:'unresolved',scope};
  const parent=nested[1];
  const source=introducer(turn.body,names,scope.start-1,parent?.start ?? 0);
  if(source?.name) return {attribution:source.name===turn.speaker?'self':'reported',
    attributedTo:source.name,link:source.witness,scope};
  if(source || parent) return {attribution:'unresolved',link:source?.witness,scope};
  const before=turn.body.slice(0,scope.start-1);
  if(/[：:]\s*$/u.test(before)) return {attribution:'unresolved',scope};
  return {attribution:'self',attributedTo:turn.speaker,scope};
}
