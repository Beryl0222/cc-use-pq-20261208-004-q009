import type { Decision, Edition, EffectiveClaim, Span } from '../schema.js';
import { digest } from '../io/files.js';
import { expect, id, list, object, only, text, unique } from '../io/shape.js';
import { effective, reviewLog } from './decisions.js';
import { relationsFor } from '../discourse/relations.js';

interface Citation {
  source: string;
  edition: string;
  turn: string;
  claim: string;
  span: Span;
  clause: Span;
  voice: string;
  mode: EffectiveClaim['assertion'];
  sense: string;
  decisions: string[];
}

export function reviewedClaims(edition:Edition,raw:unknown[]) {
  const {latest}=reviewLog(raw,edition);
  return new Map(edition.turns.map(turn=>[
    turn.id,effective(turn,latest.values()).filter(claim=>!claim.excluded),
  ]));
}

function selected(edition:Edition,reviewed:Map<string,EffectiveClaim[]>,used:Array<{turn:string;claim:string}>){
  return used.map(input=>{
    const turn=edition.turns.find(row=>row.id===input.turn);
    const claim=reviewed.get(input.turn)?.find(row=>row.id===input.claim);
    expect(turn && claim,'citation_unknown','引用的原句不可用');
    expect(claim.sense && claim.attributedTo,'citation_unresolved','义项和说话人须完成复核');
    expect(claim.assertion!=='question' && claim.assertion!=='uncertain','citation_weak','问句或未确定材料不能充作证据');
    expect(turn.body.slice(claim.term.start,claim.term.end)===claim.term.text,'citation_span','原文引文不一致');
    return {source:edition.source.id,edition:edition.fingerprint,turn:turn.id,claim:claim.id,
      span:claim.term,clause:claim.context,voice:claim.attributedTo,mode:claim.assertion,
      sense:claim.sense,decisions:[...claim.decisions]} satisfies Citation;
  });
}

export function bundle(edition:Edition,log:unknown[],raw:unknown) {
  const data=object(raw,'归档卡');
  only(data,['edition','title','citations','relations']);
  expect(data.edition===edition.fingerprint,'stale_bundle','签发卡须与原资料和词表匹配');
  const title=text(data.title,'归档标题',120);
  const refs=unique(list(data.citations,'引文',40,1).map(value=>{
    const entry=object(value,'引用');
    only(entry,['turn','claim']);
    return {turn:id(entry.turn,'发言'),claim:id(entry.claim,'主张')};
  }),row=>row.turn+'/'+row.claim,'引文');
  const reviewed=reviewedClaims(edition,log);
  const citations=selected(edition,reviewed,refs);
  const connections=unique(list(data.relations ?? [],'关系证据',40).map(row=>id(row,'关系编号')),row=>row,'关系编号');
  const graph=edition.turns.flatMap(turn=>relationsFor(turn,reviewed.get(turn.id) ?? []));
  const relations=connections.map(id=>{
    const edge=graph.find(row=>row.id===id);
    expect(edge,'relation_unknown','词间关系没有可复核的原句');
    expect(citations.some(c=>c.claim===edge.fromClaim && c.turn===edge.turn)
      && citations.some(c=>c.claim===edge.toClaim && c.turn===edge.turn),'relation_endpoint','引用关系须同时包含两端');
    return edge;
  });
  const bindings=log.length ? reviewLog(log,edition).events.map((row:Decision)=>row.id) : [];
  const material={title,edition:edition.fingerprint,glossary:edition.glossaryDigest,citations,relations,bindings};
  return {...material,digest:digest(material)};
}

export function verifyBundle(edition:Edition,log:unknown[],raw:unknown) {
  const card=object(raw,'归档卡');
  const citations=list(card.citations,'引用',40,1).map(value=>{
    const row=object(value,'引用');
    return {turn:row.turn,claim:row.claim};
  });
  const relations=list(card.relations,'关系',40).map(row=>object(row,'关系').id);
  const current=bundle(edition,log,{edition:card.edition,title:card.title,citations,relations});
  const {digest:claimed,...material}=card;
  return {valid:claimed===current.digest && digest(material)===claimed,expected:current.digest,observed:claimed};
}
