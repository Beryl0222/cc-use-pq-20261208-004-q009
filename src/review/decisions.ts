import type { Assertion, Decision, Edition, EffectiveClaim, Mention, AnnotatedTurn } from '../schema.js';
import { expect, fromOptions, id, object, only, span, text } from '../io/shape.js';

function validateValue(row:Decision,edition:Edition, mention:Mention) {
  if(row.operation==='bind'){
    expect(mention.candidates.includes(row.value),'review_candidate','选定义项不在该原句候选中');
  }else if(row.operation==='exclude'){
    expect(['yes','no'].includes(row.value),'review_exclude','排除状态须为 yes 或 no');
  }else if(row.operation==='assertion'){
    fromOptions(row.value,['affirmed','denied','uncertain','question'],'主张语气');
  }else{
    const speakers=new Set(edition.source.turns.map(turn=>turn.speaker));
    expect(row.value==='unresolved' || speakers.has(row.value),'review_speaker','归属需要真实出现的说话人名');
  }
}

export function parseDecision(raw:unknown,edition:Edition):Decision {
  const value=object(raw,'复核记录');
  only(value,['id','edition','turn','mention','operation','span','value','reviewer','reason','supersedes']);
  expect(value.edition===edition.fingerprint,'stale_edition','复核须绑定原材料及词表版本');
  const turnId=id(value.turn,'发言');
  const turn=edition.turns.find(row=>row.id===turnId);
  expect(turn,'review_turn','复核引用的发言不存在');
  const mentionId=id(value.mention,'术语位置');
  const mention=turn.mentions.find(row=>row.id===mentionId);
  expect(mention,'review_mention','复核引用的术语位置不存在');
  const cited=span(value.span,turn.body);
  expect(cited.start===mention.form.start && cited.end===mention.form.end,'review_span','复核须引用确切词形位置');
  const row:Decision={
    id:id(value.id,'复核编号'),edition:edition.fingerprint,turn:turn.id,mention:mention.id,
    span:cited,operation:fromOptions(value.operation,['bind','exclude','assertion','attribution'],'复核动作'),
    value:text(value.value,'复核决定',80),reviewer:text(value.reviewer,'审核人',100),
    reason:text(value.reason,'依据',400),supersedes:value.supersedes===undefined?undefined:id(value.supersedes,'前次记录'),
  };
  validateValue(row,edition,mention);
  return row;
}

function key(row:Decision) {
  return [row.turn,row.mention,row.operation].join('/');
}

export function reviewLog(raw:unknown[],edition:Edition){
  const events:Decision[]=[];
  const prior=new Map<string,Decision>();
  const latest=new Map<string,Decision>();
  for(const value of raw){
    const row=parseDecision(value,edition);
    expect(!prior.has(row.id),'duplicate_review','同一复核编号不可重复');
    expect(latest.get(key(row))?.id===row.supersedes,'supersedes','复核须接续当前记录');
    prior.set(row.id,row);
    latest.set(key(row),row);
    events.push(row);
  }
  return {events,latest};
}

export function effective(turn:AnnotatedTurn, decisions:Iterable<Decision>):EffectiveClaim[] {
  const local=[...decisions].filter(row=>row.turn===turn.id);
  return turn.claims.map(claim=>{
    const accepted=local.filter(row=>row.mention===claim.mention);
    const value:EffectiveClaim={...claim,excluded:false,decisions:accepted.map(row=>row.id)};
    for(const row of accepted){
      switch(row.operation){
        case 'exclude': value.excluded=row.value==='yes';break;
        case 'bind': value.sense=row.value;break;
        case 'assertion': value.assertion=row.value as Assertion;break;
        case 'attribution':
          if(row.value==='unresolved'){
            value.attribution='unresolved';
            delete value.attributedTo;
          }else{
            value.attributedTo=row.value;
            value.attribution=row.value===claim.speaker?'self':'reported';
          }
      }
    }
    return value;
  });
}

export function reviewQueue(edition:Edition,raw:unknown[]){
  const {latest}=reviewLog(raw,edition);
  return edition.turns.flatMap(turn=>effective(turn,latest.values()).filter(claim=>!claim.excluded &&
    (!claim.sense || claim.attribution==='unresolved' || claim.assertion==='uncertain')).map(claim=>({
      turn:turn.id,claim:claim.id,span:claim.term,speaker:turn.speaker,attributedTo:claim.attributedTo,
      missing:[!claim.sense?'sense':undefined,claim.attribution==='unresolved'?'attribution':undefined,
        claim.assertion==='uncertain'?'assertion':undefined].filter(Boolean),
      choices:turn.mentions.find(row=>row.id===claim.mention)?.ranked ?? [],
    })));
}
