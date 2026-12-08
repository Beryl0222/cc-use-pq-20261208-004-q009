import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { loadLines, writeJson } from '../src/io/files.js';
import { metrics } from '../src/quality/metrics.js';
import { corpus } from '../src/pipeline/corpus.js';
import { annotate } from '../src/pipeline/annotate.js';
import { prepareRelease, freezeRelease, verifyRelease } from '../src/pipeline/release.js';
import { receipt, inventoryChanges } from '../src/pipeline/inventory.js';
import { vocabulary, examples } from '../src/demo/samples.js';

const run=promisify(execFile);
const scope={audience:'classroom',collections:['lacquer'],maxPending:10,allowReported:false};

test('发布范围限制可见转述，核准摘要与已发行包一致',()=>{
  const data=corpus({label:'archive',sources:examples},vocabulary);
  const view=prepareRelease(data,vocabulary,scope);
  assert.equal(view.rows.length,1);
  assert.equal(view.rows[0]?.collection,'lacquer');
  assert(view.rows[0]?.rows.every(row=>row.attributedTo===row.speaker));
  assert((view.rows[0]?.omitted ?? 0)>0);
  assert(view.approved);
  const signed=freezeRelease(data,vocabulary,{scope,digest:view.digest});
  assert(verifyRelease(signed).ok);
  assert.equal(verifyRelease({...signed,pending:signed.pending+1}).ok,false);
  assert.equal(verifyRelease({...signed,approved:false}).ok,false);
  assert.throws(()=>freezeRelease(data,vocabulary,{scope:{...scope,allowReported:true},digest:view.digest}),/已变化/);
});

test('待核资料超过约定阈值则阻止签发，其他资料可以单独核准',()=>{
  const data=corpus({label:'archive',sources:examples},vocabulary);
  const strict={...scope,maxPending:0};
  const view=prepareRelease(data,vocabulary,strict);
  assert(view.pending>0);
  assert.equal(view.approved,false);
  assert.throws(()=>freezeRelease(data,vocabulary,{scope:strict,digest:view.digest}),/待复核事项/);
  const independent=prepareRelease(data,vocabulary,{...strict,collections:['textile']});
  assert.equal(independent.pending,0);
  assert(independent.approved);
  assert.throws(()=>prepareRelease(data,vocabulary,{...scope,collections:['absent']}),/没有材料/);
});

test('标注评估分别核原句范围、语气、归属和查询泄漏',()=>{
  const source=structuredClone(examples[0]!);
  source.turns=[{id:'n1',speaker:'阿澄',body:'木胎没有用麻线。细筛网准备好了。'}];
  const ed=annotate(source,vocabulary);
  const [wood,linen,mesh]=ed.turns[0]?.claims ?? [];
  assert(wood && linen && mesh);
  const linenKey=source.id+'/n1/'+linen.mention;
  const meshKey=source.id+'/n1/'+mesh.mention;
  const result=metrics(ed,[],{edition:ed.fingerprint,rows:[
    {turn:'n1',span:wood.term,outcome:'tag',mode:'affirmed',sense:'wood',voice:'阿澄'},
    {turn:'n1',span:linen.term,outcome:'tag',mode:'affirmed',sense:'linen',voice:'阿澄'},
    {turn:'n1',span:mesh.term,outcome:'ignore'},
  ],queries:[
    {id:'clean',slice:'polarity',input:{senses:['linen']},expected:[],forbid:[linenKey]},
    {id:'context',slice:'lexical',input:{senses:['mesh']},expected:[meshKey],forbid:[linenKey]},
  ]});
  assert.deepEqual(result.judgments.detection,{tp:2,fp:1,fn:0,precision:2/3,recall:1,f1:.8});
  assert.equal(result.judgments.assertion.accuracy,.5);
  assert.equal(result.judgments.voice.accuracy,1);
  assert.equal(result.retrieval[0]?.reciprocal,null);
  assert.deepEqual(result.retrieval[0]?.leak,[]);
  assert.equal(result.retrieval[1]?.reciprocal,1);
  assert.equal(result.slices.find(row=>row.slice==='lexical')?.mrr,1);
});

test('目录收据核对移除、处理版变化和原有审阅改版',()=>{
  const all=corpus({label:'archive',sources:examples},vocabulary);
  const first=receipt(all,vocabulary);
  const copy=structuredClone(examples[0]!);
  copy.turns[0]!.body+='旁边还有木胎。';
  const current=corpus({label:'archive',sources:[copy]},vocabulary);
  const diff=inventoryChanges(current,vocabulary,first);
  assert.deepEqual(diff.counts,{added:0,removed:1,reannotated:1,reviewed:0,unchanged:0});
  assert(diff.changedIndex);
  assert.throws(()=>inventoryChanges(current,vocabulary,{...first,index:'f'.repeat(64)}),/不能复核/);
  assert.throws(()=>inventoryChanges({...current,label:'other'},vocabulary,first),/另一份资料集/);
  const ed=all.editions[0]!;
  const turn=ed.turns[0]!;
  const part=turn.mentions[0]!;
  all.reviews.set(ed.fingerprint,[{id:'exclude',edition:ed.fingerprint,turn:turn.id,mention:part.id,
    operation:'exclude',span:part.form,value:'yes',reviewer:'编辑',reason:'摘除提问中的词形'}]);
  const changed=inventoryChanges(all,vocabulary,first);
  assert.equal(changed.counts.reviewed,1);
  assert.equal(changed.counts.unchanged,1);
});

test('实际 CLI 生成可复核的 UTF-8 输出，错误保留已有交付文件',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'craft-cli-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const dictionary=join(dir,'vocabulary.json');
  const notes=join(dir,'source.json');
  const output=join(dir,'out.json');
  await writeFile(dictionary,JSON.stringify(vocabulary));
  await writeFile(notes,JSON.stringify(examples[0]));
  writeJson(output,{original:true});
  const expected=await readFile(output,'utf8');
  await assert.rejects(()=>run(process.execPath,['dist/src/cli.js','annotate',dictionary,join(dir,'missing.json'),'--out',output]));
  assert.equal(await readFile(output,'utf8'),expected);
  await run(process.execPath,['dist/src/cli.js','annotate',dictionary,notes,'--out',output]);
  const converted=JSON.parse(await readFile(output,'utf8')) as {source:{id:string}};
  assert.equal(converted.source.id,'wood-record');
  assert.equal((await readdir(dir)).length,3);
  const {stdout}=await run(process.execPath,['dist/src/cli.js','demo']);
  const passed=JSON.parse(stdout) as {sources:number};
  assert.equal(passed.sources,2);
});

test('JSONL 读取报告准确的损坏行并允许空行和 BOM',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'craft-lines-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'data.jsonl');
  await writeFile(path,'\uFEFF{"id":"first"}\n\n{"id":"second"}\n');
  assert.deepEqual(loadLines(path),[{id:'first'},{id:'second'}]);
  await writeFile(path,'{"id":"first"}\n\n{broken\n');
  assert.throws(()=>loadLines(path),/第 3 行/);
});
