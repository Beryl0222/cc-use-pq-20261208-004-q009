import type { Decision, Edition, EffectiveClaim, Span } from '../schema.js';
import { digest } from '../io/files.js';
import { expect } from '../io/shape.js';
import { lexicalTerms, normalized } from '../text/projection.js';
import { effective, reviewLog } from '../review/decisions.js';

export interface Passage {
  key: string;
  edition: string;
  glossary: string;
  glossaryDigest: string;
  source: string;
  title: string;
  collection: string;
  turn: string;
  body: string;
  claim: EffectiveClaim;
  terms: Map<string,number>;
  length: number;
  lexical: string;
}

export interface SearchIndex {
  rows: Passage[];
  terms: Map<string,number>;
  mean: number;
  fingerprint: string;
}

function counter(values:string[]): Map<string,number> {
  const map=new Map<string,number>();
  for(const term of values) map.set(term,(map.get(term) ?? 0)+1);
  return map;
}

function rowsFor(edition:Edition,selected:Decision[]):Passage[] {
  const rows:Passage[]=[];
  for(const turn of edition.turns){
    for(const claim of effective(turn,selected)){
      if(claim.excluded || !claim.sense || !claim.attributedTo || claim.attribution==='unresolved') continue;
      const terms=lexicalTerms(claim.context.text);
      rows.push({
        key:edition.source.id+'/'+turn.id+'/'+claim.mention,edition:edition.fingerprint,
        glossary:edition.glossary,glossaryDigest:edition.glossaryDigest,source:edition.source.id,
        title:edition.source.title,collection:edition.source.collection,turn:turn.id,
        body:turn.body,claim,terms:counter(terms),length:terms.length, lexical:normalized(claim.context.text),
      });
    }
  }
  return rows;
}

export function buildIndex(editions:Edition[], reviews:Map<string,unknown[]> = new Map()):SearchIndex {
  const ids=new Set<string>();
  for(const edition of editions){
    expect(!ids.has(edition.source.id),'duplicate_source','检索目录中一份资料只能有一个现行版');
    ids.add(edition.source.id);
  }
  for(const edition of reviews.keys()) expect(editions.some(row=>row.fingerprint===edition),'orphan_reviews','复核记录不属于索引材料');
  const current=[...editions].sort((a,b)=>a.source.id.localeCompare(b.source.id));
  const rows=current.flatMap(ed=>{
    const log=reviewLog(reviews.get(ed.fingerprint) ?? [],ed);
    return rowsFor(ed,[...log.latest.values()]);
  });
  const terms=counter(rows.flatMap(row=>[...row.terms.keys()]));
  const mean=rows.length?rows.reduce((sum,row)=>sum+row.length,0)/rows.length:1;
  const fingerprint=digest({editions:current.map(ed=>ed.fingerprint), rows:rows.map(row=>[row.key,row.claim])});
  return {rows,terms,mean:Math.max(mean,1),fingerprint};
}

export function clip(source:string, span:Span, radius=28) {
  const graphemes=[...new Intl.Segmenter('zh',{granularity:'grapheme'}).segment(source)];
  const first=graphemes.findIndex(g=>g.index+g.segment.length>span.start);
  const last=graphemes.findIndex(g=>g.index>=span.end);
  const a=graphemes[Math.max(first-radius,0)]?.index ?? 0;
  const b=last<0?source.length:graphemes[last+radius]?.index ?? source.length;
  return {text:source.slice(a,b),start:a,end:b,focus:{start:span.start-a,end:span.end-a}};
}

export function verifyPassage(passage:Passage) {
  const span=passage.claim.term;
  const context=passage.claim.context;
  const quote=passage.body.slice(span.start,span.end);
  return quote===span.text && passage.body.slice(context.start,context.end)===context.text &&
    context.start<=span.start && context.end>=span.end;
}
