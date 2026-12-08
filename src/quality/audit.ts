import type { Edition, Glossary, Reason, Span } from '../schema.js';

interface Finding {
  turn:string;
  kind:string;
  detail:string;
  span?:Span;
}

function matches(body:string,span:Span) {
  return span.start>=0 && span.end>span.start && span.end<=body.length && body.slice(span.start,span.end)===span.text;
}
function context(body:string, outer:Span,inner:Span){
  return matches(body,outer) && outer.start<=inner.start && outer.end>=inner.end;
}

export function audit(edition:Edition, glossary:Glossary){
  const findings:Finding[]=[];
  const catalog=new Set(glossary.senses.map(row=>row.id));
  const source=new Map(edition.source.turns.map(row=>[row.id,row]));
  const metrics={turns:0,mentions:0,unresolved:0,negative:0,reported:0};
  for(const section of edition.turns){
    metrics.turns++;
    const original=source.get(section.id);
    if(!original || original.body!==section.body || original.speaker!==section.speaker){
      findings.push({turn:section.id,kind:'changed_source',detail:'处理版与原记录分段不符'});
      continue;
    }
    const body=original.body;
    let previousEnd=0;
    const claimed=new Set<string>();
    for(const row of section.mentions){
      metrics.mentions++;
      if(row.status!=='resolved') metrics.unresolved++;
      if(!matches(body,row.form) || row.form.start<previousEnd || !context(body,row.clause,row.form)){
        findings.push({turn:section.id,kind:'bad_span',detail:'术语原始范围有误',span:row.form});
      }
      if(row.candidates.some(id=>!catalog.has(id)) || (row.sense!==undefined && !row.candidates.includes(row.sense))){
        findings.push({turn:section.id,kind:'bad_sense',detail:'义项不在适用词表中',span:row.form});
      }
      const cues=row.ranked.flatMap(candidate=>candidate.reasons);
      for(const cue of cues){
        if(!matches(body,cue.cue) || !validReason(cue)){
          findings.push({turn:section.id,kind:'bad_cue',detail:'消歧提示无法对应原文',span:cue.cue});
        }
      }
      previousEnd=row.form.end;
    }
    for(const claim of section.claims){
      if(claim.assertion==='denied') metrics.negative++;
      if(claim.attribution==='reported') metrics.reported++;
      const base=section.mentions.find(row=>row.id===claim.mention);
      if(!base || claimed.has(claim.mention) || base.form.start!==claim.term.start || base.form.end!==claim.term.end){
        findings.push({turn:section.id,kind:'claim_link',detail:'术语和语气标注不相符',span:claim.term});
      }
      if(!matches(body,claim.term) || !context(body,claim.context,claim.term) ||
         (claim.cue && !context(body,claim.context,claim.cue)) || (claim.link && !matches(body,claim.link))){
        findings.push({turn:section.id,kind:'claim_span',detail:'引文或归属依据越界',span:claim.term});
      }
      if(claim.attribution==='unresolved' && claim.attributedTo ||
         claim.attribution==='self' && claim.attributedTo!==original.speaker ||
         claim.attribution==='reported' && (!claim.attributedTo || claim.attributedTo===original.speaker)){
        findings.push({turn:section.id,kind:'claim_voice',detail:'说话人与原始引文归属冲突',span:claim.term});
      }
      claimed.add(claim.mention);
    }
    if(claimed.size!==section.mentions.length) findings.push({turn:section.id,kind:'missing_claim',detail:'存在未处理术语'});
  }
  return {edition:edition.fingerprint,ok:findings.length===0,metrics,findings};
}

function validReason(reason:Reason) {
  return Number.isInteger(reason.delta) && reason.delta!==0 && Math.abs(reason.delta)<=4;
}
