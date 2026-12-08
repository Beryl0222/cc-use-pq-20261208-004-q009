import assert from 'node:assert/strict';
import { annotate } from '../pipeline/annotate.js';
import { buildIndex } from '../retrieval/index.js';
import { search } from '../retrieval/search.js';
import { prepareRelease, freezeRelease, verifyRelease } from '../pipeline/release.js';
import { relationSummary } from '../discourse/relations.js';
import { vocabulary, examples } from './samples.js';
import { audit } from '../quality/audit.js';
import { bundle, verifyBundle } from '../review/cited.js';
import { reviewQueue } from '../review/decisions.js';

export function demo(){
  const editions=examples.map(row=>annotate(row,vocabulary));
  const edition=editions[0];
  assert(edition);
  assert(audit(edition,vocabulary).ok);
  const phrase=edition.turns[1]?.claims.find(claim=>claim.term.text==='壓邊');
  assert(phrase);
  assert.equal(phrase.sense,'line-motif');
  assert.equal(phrase.attributedTo,'阿澄');
  assert.equal(phrase.attribution,'reported');
  assert.equal(edition.source.turns[1]?.body.slice(phrase.term.start,phrase.term.end),'壓邊');
  const candidates=reviewQueue(edition,[]);
  const unclear=candidates.find(row=>row.turn==='unknown');
  assert(unclear);
  const base=edition.turns.find(turn=>turn.id==='unknown')?.mentions[0];
  assert(base);
  const review={
    id:'review-voice',edition:edition.fingerprint,turn:'unknown',mention:base.id,span:base.form,
    operation:'attribution',value:'阿澄',reviewer:'合成口述资料复核员',reason:'训练材料确认实际发言人',
  };
  const reviews=new Map([[edition.fingerprint,[review]]]);
  const index=buildIndex(editions,reviews);
  const normal=search(index,{senses:['line-motif'],caption:'纹样',attribution:'reported'});
  assert.equal(normal.results[0]?.attributedTo,'阿澄');
  assert.equal(normal.results[0]?.term.text,'壓邊');
  assert(!search(index,{senses:['linen']}).results.some(row=>row.assertion==='denied'));
  assert(search(index,{senses:['linen'],modes:['denied']}).total>0);
  const graph=relationSummary(edition);
  const edge=graph.edges.find(row=>row.relation==='uses' && row.tail==='lacquer');
  assert(edge);
  const card=bundle(edition,[review],{edition:edition.fingerprint,title:'漆盘使用材料',
    citations:[{turn:edge.turn,claim:edge.fromClaim},{turn:edge.turn,claim:edge.toClaim}],relations:[edge.id]});
  assert(verifyBundle(edition,[review],card).valid);
  const scope={audience:'classroom',collections:['lacquer','textile'],maxPending:20,allowReported:true};
  const corpus={label:'training',editions,reviews};
  const draft=prepareRelease(corpus,vocabulary,scope);
  const released=freezeRelease(corpus,vocabulary,{scope,digest:draft.digest});
  assert(verifyRelease(released).ok);
  return {sources:editions.length,quoted:normal.results[0]?.term,voice:normal.results[0]?.attributedTo,
    report:released.digest,card:card.digest,excerpts:released.rows.reduce((count,row)=>count+row.rows.length,0)};
}
