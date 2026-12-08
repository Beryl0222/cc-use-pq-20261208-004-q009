import type { Edition, Glossary } from '../schema.js';
import { audit } from '../quality/audit.js';
import { relationSummary } from '../discourse/relations.js';
import { digest } from '../io/files.js';
import { expect, id, integer, list, object, only, unique } from '../io/shape.js';
import { reviewQueue } from '../review/decisions.js';
import { reviewedClaims } from '../review/cited.js';
import { catalog, type Corpus } from './corpus.js';

interface Policy {
  audience:string;
  collections:string[];
  maxPending:number;
  allowReported:boolean;
}

function policy(raw:unknown):Policy {
  const row=object(raw,'资料发布范围');
  only(row,['audience','collections','maxPending','allowReported']);
  expect(typeof row.allowReported==='boolean','policy_reported','须明确是否纳入转述');
  return {audience:id(row.audience,'发布用途'),
    collections:unique(list(row.collections,'资料组',60,1).map(row=>id(row,'资料组')),item=>item,'资料组'),
    maxPending:integer(row.maxPending,0,1_000_000,'最多待办项'),allowReported:row.allowReported};
}

function dossier(edition:Edition, vocabulary:Glossary, log:unknown[], allowed:Policy){
  const quality=audit(edition,vocabulary);
  expect(quality.ok,'edition_audit','发言和引文核对未通过');
  const pending=reviewQueue(edition,log);
  const edited=reviewedClaims(edition,log);
  const rows=[];
  let omitted=0;
  for(const turn of edition.turns){
    const governed=(edited.get(turn.id) ?? []).filter(row=>row.sense && row.attributedTo
      && (row.assertion==='affirmed' || row.assertion==='denied') && (allowed.allowReported || row.attribution==='self'));
    omitted+=turn.mentions.length-governed.length;
    edited.set(turn.id,governed);
    for(const claim of governed){
      rows.push({turn:turn.id,claim:claim.id,sense:claim.sense,form:claim.term,context:claim.context,
        speaker:claim.speaker,attributedTo:claim.attributedTo,assertion:claim.assertion,reviewedBy:claim.decisions});
    }
  }
  const relations=relationSummary(edition,edited);
  return {id:edition.source.id,edition:edition.fingerprint,collection:edition.source.collection,title:edition.source.title,
    omitted,pending:pending.length,rows,relations:relations.edges};
}

export function prepareRelease(data:Corpus,vocabulary:Glossary,raw:unknown){
  const restrictions=policy(raw);
  const view=catalog(data,vocabulary);
  const subset=data.editions.filter(row=>restrictions.collections.includes(row.source.collection));
  for(const collection of restrictions.collections){
    expect(subset.some(row=>row.source.collection===collection),'release_scope','选定资料组没有材料 '+collection);
  }
  const rows=[...subset].sort((a,b)=>a.source.id.localeCompare(b.source.id))
    .map(row=>dossier(row,vocabulary,data.reviews.get(row.fingerprint) ?? [],restrictions));
  const pending=rows.reduce((sum,row)=>sum+row.pending,0);
  const packageData={label:data.label,scope:restrictions,inventory:view.fingerprint,glossary:view.vocabularyDigest,rows,pending};
  return {...packageData,approved:pending<=restrictions.maxPending,digest:digest(packageData)};
}

export function freezeRelease(data:Corpus,vocabulary:Glossary,raw:unknown){
  const row=object(raw,'签发材料');
  only(row,['scope','digest']);
  const proposal=prepareRelease(data,vocabulary,row.scope);
  expect(proposal.digest===row.digest,'changed_release','签发原文、范围或复核决定已变化');
  expect(proposal.approved,'pending_release','待复核事项超出签发范围');
  return proposal;
}

export function verifyRelease(raw:unknown){
  const packet=object(raw,'档案包');
  const {approved,digest:expected,...material}=packet;
  const checked=typeof expected==='string' && expected===digest(material);
  const restrictions=policy(material.scope);
  const total=integer(material.pending,0,1_000_000,'待办数');
  return {ok:checked && approved===true && total<=restrictions.maxPending,actual:digest(material),expected};
}
