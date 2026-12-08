import type { AnnotatedTurn, Edition, Mention } from '../schema.js';
import { normalized } from '../text/projection.js';

function identity(turn:AnnotatedTurn,mention:Mention) {
  const normalizedQuote=normalized(mention.form.text);
  const normalizedContext=normalized(mention.clause.text);
  return turn.speaker+'\u001f'+normalizedQuote+'\u001f'+normalizedContext;
}

function entries(edition:Edition){
  return edition.turns.flatMap(turn=>turn.mentions.map(mention=>({
    turn:turn.id,mention:mention.id,span:mention.form,clause:mention.clause,
    sense:mention.sense,speaker:turn.speaker,key:identity(turn,mention),
    assertion:turn.claims.find(value=>value.mention===mention.id)?.assertion,
    attribution:turn.claims.find(value=>value.mention===mention.id)?.attributedTo,
  })));
}

export function compare(left:Edition,right:Edition){
  const a=entries(left);
  const b=entries(right);
  const buckets=new Map<string,typeof b>();
  for(const row of b){
    const prior=buckets.get(row.key) ?? [];
    prior.push(row);
    buckets.set(row.key,prior);
  }
  const usable=new Set<string>();
  const pending=[];
  const preserved=[];
  const changed=[];
  for(const old of a){
    const choices=(buckets.get(old.key) ?? []).filter(row=>!usable.has(row.mention));
    const sameTurn=choices.filter(row=>row.turn===old.turn);
    const found=sameTurn.length?sameTurn:choices;
    if(found.length!==1 || !found[0]){
      pending.push({old,candidates:found,reason:found.length?'multiple_matches':'not_present'});
      continue;
    }
    const entry=found[0];
    usable.add(entry.mention);
    if(old.sense===entry.sense && old.assertion===entry.assertion && old.attribution===entry.attribution){
      preserved.push({old,new:entry});
    }else{
      changed.push({old,new:entry});
    }
  }
  return {from:left.fingerprint,to:right.fingerprint,preserved,changed,pending,
    added:b.filter(row=>!usable.has(row.mention))};
}
