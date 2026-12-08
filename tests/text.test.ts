import assert from 'node:assert/strict';
import test from 'node:test';
import { normalized, project, toSpan, exactOccurrences, lexicalTerms } from '../src/text/projection.js';
import { clauses, quotations } from '../src/text/clauses.js';
import { TermMatcher } from '../src/terms/match.js';
import { rankMention } from '../src/terms/rank.js';
import { annotate, prepareCorpus } from '../src/pipeline/annotate.js';
import { termCases } from '../src/discourse/variants.js';
import { inspectGlossary } from '../src/terms/inspect.js';
import { corpusCollisions } from '../src/quality/collisions.js';
import { audit } from '../src/quality/audit.js';
import { glossary, transcript, span, InputError } from '../src/io/shape.js';
import { examples, vocabulary } from '../src/demo/samples.js';

const get=(index=0)=>{
  const result=examples[index];
  assert(result);
  return structuredClone(result);
};

test('规范化扩展、空白合并及简繁转换仍对应原字符簇',()=>{
  const body='🔎Ａ　\t壓邊ﬀ';
  const stream=project(body);
  assert.equal(normalized(body),'🔎a 压边ff');
  assert.equal(stream[0]?.start,0);
  assert.equal(stream[0]?.end,2);
  assert.equal(toSpan(body,stream,2,3).text,'　\t');
  const [hit]=exactOccurrences(body,'A 压边');
  assert(hit);
  assert.deepEqual(hit,{start:2,end:7,text:'Ａ　\t壓邊'});
  assert.equal(exactOccurrences(body,'f').length,0);
  assert.deepEqual(exactOccurrences(body,'ff'),[{start:7,end:8,text:'ﬀ'}]);
});

test('词形采用最长完整写法并保留重复出现位置',()=>{
  const matcher=new TermMatcher(vocabulary);
  const body='细筛网配筛网，壓邊压边。';
  const matches=matcher.find(body);
  assert.deepEqual(matches.map(row=>row.form.text),['细筛网','筛网','壓邊','压边']);
  assert.deepEqual(matches.map(row=>row.form.start),[0,4,7,9]);
  assert.deepEqual(matches[2]?.candidates,['line-motif','line-sew']);
  assert.equal(matches[2]?.norm,'压边');
  assert.equal(matches[3]?.form.end,11);
});

test('中文连续字和英文料号索引不把内部 ASCII 子串当独立词',()=>{
  const vocab=structuredClone(vocabulary);
  vocab.senses.push({id:'grade',label:'级别',kind:'material',forms:['B12'],positive:[],negative:[],collections:[]});
  const matches=new TermMatcher(vocab).find('aB12 B123 B12 Ｂ１２ B12型');
  assert.deepEqual(matches.map(row=>row.form.text),['B12','Ｂ１２','B12']);
  assert.deepEqual(lexicalTerms('麻線与 B12'),['麻','线','与','麻线','线与','b12']);
});

test('逗号、十进制和问句边界不会破坏原始引文位置',()=>{
  const line='3.2层，可用“筛网，麻线”。有没有漆盘，或只见木胎？';
  const result=clauses(line);
  assert.deepEqual(result.map(piece=>[piece.text,piece.mood]),[
    ['3.2层','plain'],['可用“筛网，麻线”','plain'],['有没有漆盘','question'],['或只见木胎','question'],
  ]);
  assert(result.every(piece=>line.slice(piece.start,piece.end)===piece.text));
});

test('双重引述保留内外层，未闭合的引述不自动归属',()=>{
  const line='阿澄说：“前面「木胎」用过，最后大漆';
  const list=quotations(line);
  assert.deepEqual(list.map(row=>[row.depth,row.closed,row.text]),[
    [0,false,'前面「木胎」用过，最后大漆'],[1,true,'木胎'],
  ]);
  const input=get();
  input.turns.push({id:'unclosed',speaker:'小陶',body:line});
  const current=annotate(input,vocabulary);
  const claims=current.turns.at(-1)?.claims;
  assert.equal(claims?.find(row=>row.term.text==='大漆')?.attribution,'unresolved');
  assert.equal(claims?.find(row=>row.term.text==='木胎')?.attribution,'unresolved');
});

test('近处提示语与资料组参与消歧，证据片段仍属原文',()=>{
  const matcher=new TermMatcher(vocabulary);
  const body='这里有针脚，因此压边不松。';
  const match=matcher.find(body)[0];
  assert(match);
  const found=rankMention(match,clauses(body),matcher.senses,'textile','r-9');
  assert.equal(found.sense,'line-sew');
  assert.equal(found.ranked[0]?.score,3);
  assert.equal(found.ranked[0]?.reasons[0]?.cue.text,'针脚');
  const reason=found.ranked[0]?.reasons[0];
  assert(reason);
  assert.equal(body.slice(reason.cue.start,reason.cue.end),'针脚');
});

test('没有辨义依据时保留候选，不把固定排序当作结论',()=>{
  const input=get();
  input.collection='neutral';
  input.turns=[{id:'solo',speaker:'小陶',body:'这叫压边。'}];
  const edition=annotate(input,vocabulary);
  const mention=edition.turns[0]?.mentions[0];
  assert.equal(mention?.sense,undefined);
  assert.equal(mention?.status,'ambiguous');
  assert.deepEqual(mention?.ranked.map(row=>row.score),[0,0]);
  assert.equal(edition.turns[0]?.claims[0]?.sense,undefined);
});

test('近似词表冲突和跨组用词复核以资料范围为准',()=>{
  const corpus=prepareCorpus(examples,vocabulary);
  const result=inspectGlossary(vocabulary,corpus);
  const pressure=result.groups.find(row=>row.form==='压边');
  assert(pressure);
  assert.deepEqual(pressure.senses,['line-motif','line-sew']);
  assert.equal(pressure.ties[0]?.scope,'separate');
  assert(pressure.observed.documents>=2);
  const text=termCases(corpus,{form:'壓邊',collections:['textile']});
  assert.equal(text.groups.length,1);
  assert(text.totals.every(row=>row.key!=='line-motif'));
});

test('近句对照记录同样表述在不同资料组的意义分歧',()=>{
  const one=get();
  const two=get(1);
  one.turns=[{id:'same',speaker:'阿澄',body:'这个新样的压边终于做好。'}];
  two.turns=structuredClone(one.turns);
  const editions=prepareCorpus([one,two],vocabulary);
  const pairs=corpusCollisions(editions,vocabulary);
  assert.equal(pairs.length,1);
  assert.equal(pairs[0]?.score,1);
  assert.equal(pairs[0]?.diverged,true);
  assert.equal(corpusCollisions([editions[0]!],vocabulary).length,0);
});

test('材料拒绝卷内重号、无关字段、坏引用位置',()=>{
  const original=get();
  const turn=original.turns[0];
  assert(turn);
  original.turns.push(turn);
  assert.throws(()=>transcript(original),(e:unknown)=>e instanceof InputError && e.code==='duplicate');
  assert.throws(()=>span({start:1,end:2,text:'x'},'🔎x'),/切开字符/);
  assert.throws(()=>span({start:2,end:3,text:'y'},'🔎x'),/对应原文/);
  assert.throws(()=>transcript({...get(),origin:'elsewhere'}),/未知字段/);
  assert.throws(()=>prepareCorpus([get(),get()],vocabulary),/重复资料/);
  assert.throws(()=>glossary({...vocabulary,senses:[vocabulary.senses[0],vocabulary.senses[0]]}),/重复/);
});

test('审计追查篡改的原话和引文关联',()=>{
  const edition=annotate(get(),vocabulary);
  assert(audit(edition,vocabulary).ok);
  const row=edition.turns[0]?.claims[0];
  assert(row);
  row.term={...row.term,text:'伪造'};
  row.attribution='reported';
  row.attributedTo=edition.turns[0]?.speaker;
  const issues=audit(edition,vocabulary).findings.map(finding=>finding.kind);
  assert(issues.includes('claim_span'));
  assert(issues.includes('claim_voice'));
});
