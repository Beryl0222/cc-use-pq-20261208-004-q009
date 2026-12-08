import type { AnnotatedTurn, Claim, Edition, Glossary, Transcript, Turn } from '../schema.js';
import { digest } from '../io/files.js';
import { expect, glossary, transcript } from '../io/shape.js';
import { clauses } from '../text/clauses.js';
import { TermMatcher } from '../terms/match.js';
import { rankMention } from '../terms/rank.js';
import { voiceFor } from '../discourse/voice.js';
import { assertionFor } from '../discourse/assertion.js';

export const annotationRevision='oral-craft-1';

function analyzeTurn(turn:Turn, names:string[], collection:string, matcher:TermMatcher):AnnotatedTurn {
  const split=clauses(turn.body);
  const matches=matcher.find(turn.body);
  const mentions=matches.map(match=>rankMention(match,split,matcher.senses,collection,
    turn.id+'-'+match.form.start+'-'+match.form.end));
  const claims=mentions.map(mention=>{
    const voice=voiceFor(turn,mention.form,names);
    const chunk=split.find(row=>row.start<=mention.form.start && row.end>=mention.form.end) ??
      {...mention.clause,mood:'plain' as const,sentence:-1};
    const context=assertionFor(turn.body,mention.form,chunk,voice);
    const claim:Claim={
      id:'claim-'+mention.id, mention:mention.id, term:mention.form,sense:mention.sense,
      speaker:turn.speaker,attribution:voice.attribution,attributedTo:voice.attributedTo,link:voice.link,
      ...context,
    };
    return claim;
  });
  return {...turn,mentions,claims};
}

export function annotate(rawSource:unknown,rawGlossary:unknown):Edition {
  const source=transcript(rawSource);
  const vocab=glossary(rawGlossary);
  return annotateValidated(source,vocab,new TermMatcher(vocab));
}

function annotateValidated(source:Transcript,vocab:Glossary,matcher:TermMatcher):Edition {
  const names=[...new Set(source.turns.map(row=>row.speaker))]
    .sort((a,b)=>b.length-a.length || a.localeCompare(b,'zh'));
  const glossaryDigest=digest(vocab);
  return {
    source,glossary:vocab.version,glossaryDigest,fingerprint:digest({engine:annotationRevision,source,glossaryDigest}),
    turns:source.turns.map(turn=>analyzeTurn(turn,names,source.collection,matcher)),
  };
}

export function prepareCorpus(rawSources:unknown[],rawGlossary:unknown):Edition[] {
  expect(rawSources.length>0 && rawSources.length<=1500,'corpus_size','资料数须为 1 至 1500');
  const vocabulary=glossary(rawGlossary);
  const matcher=new TermMatcher(vocabulary);
  const seen=new Set<string>();
  return rawSources.map(raw=>{
    const source=transcript(raw);
    expect(!seen.has(source.id),'duplicate_source','重复资料 '+source.id);
    seen.add(source.id);
    return annotateValidated(source,vocabulary,matcher);
  });
}
