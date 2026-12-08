import type { Edition, Span } from '../schema.js';
import { digest } from '../io/files.js';
import { expect, id, object, only, span } from '../io/shape.js';
import { reviewedClaims } from './cited.js';

function reparse(edition:Edition,input:unknown){
  const request=object(input,'原句证明');
  only(request,['edition','turn','claim','span']);
  expect(request.edition===edition.fingerprint,'stale_proof','原句证明引用的资料版次不对');
  const turn=id(request.turn,'发言轮');
  const original=edition.source.turns.find(row=>row.id===turn);
  expect(original,'unknown_turn','原句发言轮不存在');
  const claim=id(request.claim,'主张编号');
  const quote=span(request.span,original.body);
  return {original,claim,quote};
}

function containing(original:string,range:Span){
  const sentences=Array.from(original.matchAll(/[。！？!?\n]/gu));
  const starts=sentences.filter(row=>row.index<range.start);
  const start=starts.length?(starts.at(-1)?.index ?? -1)+1:0;
  const after=sentences.find(row=>row.index>=range.end);
  const end=after?after.index+1:original.length;
  return {start,end,text:original.slice(start,end)};
}

export function prove(edition:Edition, log:unknown[], input:unknown){
  const {original, claim, quote}=reparse(edition,input);
  const part=edition.turns.find(row=>row.id===original.id);
  const rendered=reviewedClaims(edition,log).get(original.id)?.find(row=>row.id===claim);
  expect(rendered && part,'claim_unavailable','没有现行可核的主张');
  expect(rendered.term.start===quote.start && rendered.term.end===quote.end &&
    rendered.term.text===quote.text,'wrong_claim_span','原话位置与此项主张不符');
  const observed=part.claims.find(row=>row.id===claim);
  const meaning=part.mentions.find(row=>row.id===rendered.mention);
  const before=containing(original.body,quote);
  const material={
    edition:edition.fingerprint,glossary:edition.glossary,glossaryFingerprint:edition.glossaryDigest,
    source:edition.source.id,turn:original.id,speaker:original.speaker,quote,window:before,
    originalDecision:observed,effectiveDecision:rendered,meaning,
  };
  return {...material,digest:digest(material)};
}

export function neighboringTurns(edition:Edition,turnId:string){
  const index=edition.source.turns.findIndex(row=>row.id===turnId);
  expect(index>=0,'unknown_turn','没有该发言轮');
  return {
    edition:edition.fingerprint,before:edition.source.turns[index-1],
    current:edition.source.turns[index],after:edition.source.turns[index+1],
  };
}
