import type { Edition, Glossary } from '../schema.js';
import { digest } from '../io/files.js';
import { expect, id, list, object, only, unique } from '../io/shape.js';
import { prepareCorpus } from './annotate.js';
import { reviewLog } from '../review/decisions.js';
import { audit } from '../quality/audit.js';
import { buildIndex } from '../retrieval/index.js';

export interface Corpus {
  label: string;
  editions: Edition[];
  reviews: Map<string,unknown[]>;
}

export function corpus(input:unknown,vocabulary:Glossary){
  const main=object(input,'资料集');
  only(main,['label','sources','reviews']);
  const label=id(main.label,'资料集编号');
  const editions=prepareCorpus(list(main.sources,'原材料',1500,1),vocabulary);
  const bySource=new Map(editions.map(edition=>[edition.source.id,edition]));
  const reviewSets=unique(list(main.reviews ?? [],'复核集',1500).map(raw=>{
    const row=object(raw,'复核组');
    only(row,['source','items']);
    const source=id(row.source,'资料编号');
    const edition=bySource.get(source);
    expect(edition,'invalid_review_source','复核材料不在本资料集');
    const items=list(row.items,'复核条目',20000);
    return {edition, log:reviewLog(items,edition)};
  }),row=>row.edition.source.id,'复核资料编号');
  const reviews=new Map(reviewSets.map(row=>[row.edition.fingerprint,row.log.events]));
  return {label,editions,reviews};
}

export function catalog(data:Corpus, vocabulary:Glossary){
  const rows=data.editions.map(edition=>{
    const findings=audit(edition,vocabulary);
    expect(findings.ok,'bad_annotation','无法归档 '+edition.source.id+' 的标注');
    const log=reviewLog(data.reviews.get(edition.fingerprint) ?? [],edition);
    return {id:edition.source.id,title:edition.source.title,collection:edition.source.collection,edition:edition.fingerprint,
      reviewed:log.events.length,scope:edition.source.locale,...findings.metrics};
  }).sort((a,b)=>a.id.localeCompare(b.id));
  const byCollection=new Map<string,{documents:number;mentions:number;unresolved:number;reviews:number}>();
  for(const row of rows){
    const totals=byCollection.get(row.collection) ?? {documents:0,mentions:0,unresolved:0,reviews:0};
    totals.documents++;
    totals.mentions+=row.mentions;
    totals.unresolved+=row.unresolved;
    totals.reviews+=row.reviewed;
    byCollection.set(row.collection,totals);
  }
  const index=buildIndex(data.editions,data.reviews);
  const list=rows.map(row=>({id:row.id,fingerprint:row.edition,
    log:digest(data.reviews.get(row.edition) ?? [])}));
  return {label:data.label,vocabulary:vocabulary.version,vocabularyDigest:digest(vocabulary),
    index:index.fingerprint,claimsAvailable:index.rows.length,editions:rows,
    collections:[...byCollection.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([collection,val])=>({collection,...val})),
    fingerprint:digest({label:data.label,index:index.fingerprint,list})};
}

export function pick(data:Corpus,key:string){
  const edition=data.editions.find(row=>row.source.id===key);
  expect(edition,'unknown_source','没有该资料');
  return {edition, log:data.reviews.get(edition.fingerprint) ?? []};
}
