import assert from 'node:assert/strict';
import test from 'node:test';
import { annotate } from '../src/pipeline/annotate.js';
import { annotationWarnings } from '../src/quality/inspect.js';
import { examples, vocabulary } from '../src/demo/samples.js';

test('诊断为词义冲突、转述缺失和未闭引语展示各自原始位置',()=>{
  const source=structuredClone(examples[0]!);
  source.collection='neutral';
  source.turns=[
    {id:'ambiguous',speaker:'晓禾',body:'这里叫压边，这或许不是我们用的做法。'},
    {id:'report',speaker:'晓禾',body:'他说：“也许用麻線，后来还有大漆'},
  ];
  const edition=annotate(source,vocabulary);
  const report=annotationWarnings(edition);
  assert.equal(report.counts.meaning_tie,1);
  assert.equal(report.counts.unclosed_quote,1);
  assert.equal(report.counts.unresolved_voice,2);
  const issue=report.warnings.find(row=>row.code==='unclosed_quote');
  assert(issue);
  assert.equal(issue.span.text,'也许用麻線，后来还有大漆');
  for(const item of report.warnings){
    const body=source.turns.find(row=>row.id===item.turn)?.body;
    assert.equal(body?.slice(item.span.start,item.span.end),item.span.text);
  }
});
