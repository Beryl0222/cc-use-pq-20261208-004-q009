import type { Edition } from '../schema.js';
import { quotations } from '../text/clauses.js';

export function annotationWarnings(edition:Edition){
  const warnings=[];
  for(const turn of edition.turns){
    for(const quotation of quotations(turn.body)){
      if(!quotation.closed) warnings.push({turn:turn.id,span:quotation,code:'unclosed_quote'});
    }
    for(const mention of turn.mentions){
      const first=mention.ranked[0];
      const second=mention.ranked[1];
      if(!first) continue;
      if(first.score<0){
        warnings.push({turn:turn.id,span:mention.form,code:'negative_cue'});
      }else if(second && first.score-second.score<2){
        warnings.push({turn:turn.id,span:mention.form,code:'meaning_tie'});
      }
    }
    for(const claim of turn.claims){
      if(claim.attribution==='unresolved'){
        warnings.push({turn:turn.id,span:claim.link ?? claim.term,code:'unresolved_voice'});
      }
      if(claim.assertion==='uncertain'){
        warnings.push({turn:turn.id,span:claim.cue ?? claim.term,code:'uncertain_assertion'});
      }
    }
  }
  warnings.sort((a,b)=>a.turn.localeCompare(b.turn) || a.span.start-b.span.start || a.code.localeCompare(b.code));
  const codes=new Map<string,number>();
  for(const row of warnings) codes.set(row.code,(codes.get(row.code) ?? 0)+1);
  return {edition:edition.fingerprint,warnings,counts:Object.fromEntries(codes)};
}
