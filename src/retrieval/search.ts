import type { Passage, SearchIndex } from './index.js';
import { clip, verifyPassage } from './index.js';
import { parseQuery, type Query } from './query.js';
import { exactOccurrences } from '../text/projection.js';

function eligibility(p:Passage,q:Query):boolean {
  if(!q.modes.includes(p.claim.assertion)) return false;
  if(q.attribution!=='both' && p.claim.attribution!==q.attribution) return false;
  if(q.collections.length && !q.collections.includes(p.collection)) return false;
  if(q.senses.length && !q.senses.includes(p.claim.sense ?? '')) return false;
  if(q.voice && p.claim.attributedTo!==q.voice) return false;
  if(q.phrases.some(word=>!p.lexical.includes(word)) || q.avoid.some(word=>p.lexical.includes(word))) return false;
  return true;
}

function bm25(p:Passage,q:Query,index:SearchIndex) {
  const result:Array<{term:string;weight:number}>=[];
  for(const term of q.terms){
    const frequency=p.terms.get(term) ?? 0;
    if(!frequency) continue;
    const documents=index.terms.get(term) ?? 0;
    const idf=Math.log(1+(index.rows.length-documents+.5)/(documents+.5));
    const cost=frequency+1.2*(.33+.67*p.length/index.mean);
    result.push({term,weight:idf*frequency*2.2/cost});
  }
  return result;
}

export function search(index:SearchIndex,raw:unknown) {
  const query=parseQuery(raw);
  const matches=[];
  for(const row of index.rows){
    if(!eligibility(row,query) || !verifyPassage(row)) continue;
    const terms=bm25(row,query,index);
    if(query.terms.length && !terms.length) continue;
    const sourceScore=row.claim.attribution==='self' ? .25 : 0;
    const phraseScore=query.phrases.length*1.5;
    const score=terms.reduce((sum,item)=>sum+item.weight,sourceScore+phraseScore);
    const highlights=query.phrases.flatMap(word=>exactOccurrences(row.claim.context.text,word,row.claim.context.start));
    matches.push({
      key:row.key, score, parts:{terms,source:sourceScore,phrase:phraseScore}, source:row.source,
      title:row.title, collection:row.collection, turn:row.turn, edition:row.edition, glossary:row.glossary,
      speaker:row.claim.speaker, attributedTo:row.claim.attributedTo, attribution:row.claim.attribution,
      assertion:row.claim.assertion, sense:row.claim.sense, term:row.claim.term, context:row.claim.context,
      cue:row.claim.cue,link:row.claim.link,decisions:row.claim.decisions,highlights,
      snippet:clip(row.body,row.claim.term),
    });
  }
  matches.sort((a,b)=>b.score-a.score || a.key.localeCompare(b.key));
  return {query,index:index.fingerprint,total:matches.length,results:matches.slice(0,query.max)};
}
