import assert from 'node:assert/strict';
import test from 'node:test';
import type { Decision, Edition, Transcript } from '../src/schema.js';
import { annotate } from '../src/pipeline/annotate.js';
import { relationSummary } from '../src/discourse/relations.js';
import { reviewLog, reviewQueue } from '../src/review/decisions.js';
import { reviewedClaims, bundle, verifyBundle } from '../src/review/cited.js';
import { prove, neighboringTurns } from '../src/review/transcript-proof.js';
import { reviewReport } from '../src/quality/review-report.js';
import { examples, vocabulary } from '../src/demo/samples.js';

const base=()=>{
  const item=examples[0];
  assert(item);
  return structuredClone(item);
};

function from(turns:Transcript['turns']){
  return annotate({...base(),turns},vocabulary);
}

function decision(ed:Edition, turn:string,operation:Decision['operation'], value:string, id='review-one'){
  const item=ed.turns.find(row=>row.id===turn)?.mentions[0];
  assert(item);
  return {id,edition:ed.fingerprint,turn,mention:item.id,span:item.form,operation,value,
    reviewer:'核对岗',reason:'该轮录音已确认'};
}

test('否定、推测和问句保持不同的断言状态',()=>{
  const ed=from([{id:'a',speaker:'阿澄',body:'木胎没有用麻线，可能用细筛网。我们做过贴箔吗？'}]);
  assert.deepEqual(ed.turns[0]?.claims.map(row=>[row.term.text,row.assertion]),[
    ['木胎','affirmed'],['麻线','denied'],['细筛网','uncertain'],['贴箔','question'],
  ]);
  const denied=ed.turns[0]?.claims[1];
  assert.equal(denied?.cue?.text,'没有');
  assert.equal(denied?.context.text,'木胎没有用麻线');
  assert.notEqual(ed.turns[0]?.claims[2]?.cue?.start,denied?.cue?.start);
});

test('引号内的问句和下一个说话人的原话独立处理',()=>{
  const ed=from([
    {id:'a',speaker:'小陶',body:'阿澄说：“漆盘用了大漆吗？木胎采用大漆。” 后来我见到细筛网。'},
    {id:'b',speaker:'阿澄',body:'大漆准备好了。'},
  ]);
  assert.deepEqual(ed.turns[0]?.claims.map(row=>[row.term.text,row.assertion,row.attributedTo]),[
    ['漆盘','question','阿澄'],['大漆','question','阿澄'],['木胎','affirmed','阿澄'],
    ['大漆','affirmed','阿澄'],['细筛网','affirmed','小陶'],
  ]);
  assert.equal(ed.turns[0]?.claims[2]?.link?.text,'阿澄说');
  assert.equal(ed.turns[0]?.claims[4]?.link,undefined);
});

test('未指明的转述不等同于现场说话人，经复核可加入可靠证据',()=>{
  const ed=annotate(base(),vocabulary);
  const current=reviewQueue(ed,[]);
  const item=current.find(row=>row.turn==='unknown');
  assert.deepEqual(item?.missing,['attribution']);
  const binding=decision(ed,'unknown','attribution','阿澄');
  const next=reviewQueue(ed,[binding]);
  assert(!next.some(row=>row.turn==='unknown'));
  const row=reviewedClaims(ed,[binding]).get('unknown')?.[0];
  assert(row);
  assert.equal(row.speaker,'小陶');
  assert.equal(row.attributedTo,'阿澄');
  assert.deepEqual(row.decisions,['review-one']);
  const raw=prove(ed,[binding],{edition:ed.fingerprint,turn:'unknown',claim:row.id,span:row.term});
  assert.equal(raw.originalDecision?.attribution,'unresolved');
  assert.equal(raw.effectiveDecision.attribution,'reported');
  assert.equal(neighboringTurns(ed,'unknown').after,undefined);
});

test('人工决议只在确切原文和当前版本生效，后一次须引用前一次',()=>{
  const ed=annotate(base(),vocabulary);
  const first=decision(ed,'unknown','attribution','阿澄');
  const second={...first,id:'review-two',value:'unresolved',supersedes:first.id};
  assert.throws(()=>reviewLog([{...first,edition:'stale'}],ed),/绑定原材料/);
  assert.throws(()=>reviewLog([first,first],ed),/不可重复/);
  assert.throws(()=>reviewLog([first,{...second,supersedes:'review-different'}],ed),/接续当前记录/);
  assert.throws(()=>reviewLog([{...first,value:'未出现'}],ed),/真实出现/);
  assert.equal(reviewedClaims(ed,[first,second]).get('unknown')?.[0]?.attribution,'unresolved');
  const report=reviewReport(ed,[first,second],{start:1,size:1});
  assert.equal(report.total,2);
  assert.equal(report.rows[0]?.from,'阿澄');
  assert.equal(report.rows[0]?.to,'unresolved');
  assert.equal(report.reviewers[0]?.overturned,1);
  assert.equal(report.reviewers[0]?.inForce,1);
});

test('判定排除时原文可读，关系派生与引用同步消失',()=>{
  const ed=annotate(base(),vocabulary);
  const graph=relationSummary(ed);
  const relation=graph.edges.find(row=>row.relation==='uses');
  assert(relation);
  const raw={edition:ed.fingerprint,title:'现场配料',
    citations:[{turn:relation.turn,claim:relation.fromClaim},{turn:relation.turn,claim:relation.toClaim}],
    relations:[relation.id]};
  const built=bundle(ed,[],raw);
  assert(verifyBundle(ed,[],built).valid);
  const turn=ed.turns.find(row=>row.id===relation.turn);
  const mention=turn?.claims.find(row=>row.id===relation.toClaim)?.mention;
  const evidence=turn?.mentions.find(row=>row.id===mention);
  assert(evidence && turn);
  const review={...decision(ed,relation.turn,'exclude','yes'),mention:evidence.id,span:evidence.form};
  assert.throws(()=>bundle(ed,[review],raw),/引用的原句不可用/);
  assert(!relationSummary(ed,reviewedClaims(ed,[review])).edges.some(row=>row.id===relation.id));
  const edited={...built,title:'未经确认的标题'};
  assert.equal(verifyBundle(ed,[],edited).valid,false);
  assert.equal(turn.body.slice(evidence.form.start,evidence.form.end),evidence.form.text);
});

test('同一工具使用和避免的原话都可追到，关系不跨标点空洞',()=>{
  const ed=from([
    {id:'a',speaker:'阿澄',body:'木胎采用大漆。'},
    {id:'b',speaker:'小陶',body:'木胎不用大漆。木胎可以讨论，听说大漆另有安排。'},
  ]);
  const result=relationSummary(ed);
  assert.deepEqual(result.edges.map(row=>row.relation),['uses','avoids']);
  assert.deepEqual(result.contradictions[0]?.for,[result.edges[0]?.id]);
  assert.deepEqual(result.contradictions[0]?.against,[result.edges[1]?.id]);
  assert.equal(result.edges[1]?.voice,'小陶');
});
