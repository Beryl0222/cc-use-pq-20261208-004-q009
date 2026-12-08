import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareCorpus, annotate } from '../src/pipeline/annotate.js';
import { compare } from '../src/pipeline/compare.js';
import { corpus, catalog, pick } from '../src/pipeline/corpus.js';
import { changeReport } from '../src/quality/change-report.js';
import { buildIndex } from '../src/retrieval/index.js';
import { search } from '../src/retrieval/search.js';
import { parseQuery } from '../src/retrieval/query.js';
import { concordance, inspectOccurrences } from '../src/retrieval/concordance.js';
import { evidenceBoard } from '../src/retrieval/evidence-board.js';
import { coverage } from '../src/terms/coverage.js';
import { vocabulary, examples } from '../src/demo/samples.js';

function sample(){
  const ed=prepareCorpus(examples,vocabulary);
  return {ed,index:buildIndex(ed)};
}

test('档案检索默认只找肯定原句，需明确打开否定与转述',()=>{
  const {index}=sample();
  const positive=search(index,{senses:['linen']});
  assert(positive.total>0);
  assert(positive.results.every(row=>row.assertion==='affirmed'));
  assert(!positive.results.some(row=>row.context.text.includes('没有用')));
  const contrary=search(index,{senses:['linen'],modes:['denied'],attribution:'reported'});
  assert.equal(contrary.total,1);
  const row=contrary.results[0];
  assert(row);
  assert.equal(row.speaker,'小陶');
  assert.equal(row.attributedTo,'阿澄');
  assert.equal(row.context.text,'漆盘没有用麻線');
  assert.equal(row.snippet.text.slice(row.snippet.focus.start,row.snippet.focus.end),'麻線');
});

test('原句词组、排除词、资料组和义项共同约束检索',()=>{
  const {index}=sample();
  const hits=search(index,{caption:'“纹样上沿用压边” -针脚',collections:['lacquer'],senses:['line-motif']});
  assert.equal(hits.total,1);
  const candidate=hits.results[0];
  assert(candidate);
  assert.equal(candidate.highlights[0]?.text,'纹样上沿用壓邊');
  assert(candidate.parts.terms.reduce((n,row)=>n+row.weight,0)>0);
  assert.equal(candidate.parts.phrase,1.5);
  assert.equal(search(index,{caption:'“针脚”',senses:['line-motif']}).total,0);
  assert.equal(search(index,{caption:'“纹样上沿用压边” -纹样'}).total,0);
});

test('结构化检索拒绝空条件、重复或未知值',()=>{
  assert.throws(()=>parseQuery({caption:'-麻线'}),/须提供/);
  assert.throws(()=>parseQuery({senses:['linen','linen']}),/重复/);
  assert.throws(()=>parseQuery({caption:'大漆',modes:['maybe']}),/无效/);
  assert.throws(()=>parseQuery({caption:'大漆',arbitrary:'value'}),/未知字段/);
  assert.throws(()=>parseQuery({caption:'大漆',max:101}),/越界/);
  assert.equal(parseQuery({voice:'阿澄'}).max,12);
});

test('逐次重建的索引摘要不依赖输入资料次序，旧审阅不能套新版',()=>{
  const {ed,index}=sample();
  assert.equal(buildIndex([...ed].reverse()).fingerprint,index.fingerprint);
  assert.throws(()=>buildIndex([ed[0]!,ed[0]!]),/只能有一个/);
  assert.throws(()=>buildIndex(ed,new Map([['orphan',[]]])),/不属于索引材料/);
  const amended=structuredClone(examples[0]!);
  amended.turns[0]!.body+='原句更正。';
  const next=annotate(amended,vocabulary);
  assert.notEqual(next.fingerprint,ed[0]?.fingerprint);
  assert.notEqual(buildIndex([next,ed[1]!]).fingerprint,index.fingerprint);
});

test('一致索引分页及上下文范围都按原文展示',()=>{
  const {ed}=sample();
  const query={sense:'linen',group:'voice',size:1,start:0,around:8};
  const first=concordance(ed,new Map(),query);
  assert(first.total>=4);
  assert.equal(first.entries.length,1);
  assert.equal(first.next,1);
  assert.equal(first.groups.reduce((sum,row)=>sum+row.count,0),first.total);
  const next=concordance(ed,new Map(),{...query,start:first.next});
  assert.notDeepEqual(first.entries[0],next.entries[0]);
  const actual=inspectOccurrences(ed[0]!,'reprise','麻线');
  assert.equal(actual[0]?.span.text,'麻線');
  assert.equal(actual[0]?.matched.length,1);
  assert.throws(()=>inspectOccurrences(ed[0]!,'missing','麻线'),/不存在/);
});

test('对照板列出相反判断，引用去重时不会把转述重复算作独立声音',()=>{
  const {index}=sample();
  const result=evidenceBoard(index,{query:{senses:['linen']},max:8});
  assert.deepEqual(result.contrasting,['linen']);
  assert.equal(result.voices.length,result.count);
  assert(result.groups.some(row=>row.mode==='denied'));
  const narrow=evidenceBoard(index,{query:{senses:['linen'],collections:['textile']},focus:['lacquer']});
  assert.equal(narrow.count,0);
  const inclusive=evidenceBoard(index,{query:{senses:['linen']},distinctVoices:false});
  assert(inclusive.count>result.count);
});

test('版本比较区分标注变化和有歧义的重复句',()=>{
  const item=structuredClone(examples[0]!);
  item.turns=[{id:'u-a',speaker:'阿澄',body:'木胎采用大漆。大漆采用大漆。'}];
  const left=annotate(item,vocabulary);
  const next=structuredClone(item);
  next.turns[0]!.body='木胎采用大漆。大漆采用大漆。大漆采用大漆。';
  const right=annotate(next,vocabulary);
  const result=compare(left,right);
  assert(result.pending.some(row=>row.reason==='multiple_matches'));
  assert(result.preserved.some(row=>row.old.span.text==='木胎'));
  const report=changeReport(left,right,{focus:['lacquer']});
  assert(report.added.length>=2);
  assert(report.bySense.find(row=>row.id==='lacquer')?.deltas.some(row=>row.after>row.before));
  assert.throws(()=>changeReport(left,annotate(examples[1],vocabulary),{}),/同一份资料/);
});

test('词形覆盖按义项和资料组统计，资料目录支持稳定审计',()=>{
  const docs=corpus({label:'workshop',sources:examples},vocabulary);
  const current=catalog(docs,vocabulary);
  assert.equal(current.editions.length,2);
  assert(current.collections.every(row=>row.documents===1));
  assert.equal(pick(docs,'wood-record').edition.source.collection,'lacquer');
  const result=coverage(docs.editions,vocabulary,{min:1,sample:1});
  const textile=result.collections.find(row=>row.group==='textile');
  const label=textile?.rows.find(row=>row.sense==='line-sew');
  assert(label && label.resolved>=1);
  assert.equal(label.witnesses.length,1);
  const denied=textile?.rows.find(row=>row.sense==='line-motif');
  assert(denied?.formsNotResolved.includes('压边'));
});
