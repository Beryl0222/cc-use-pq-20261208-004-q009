import { bundle, reviewedClaims, verifyBundle } from './review/cited.js';
import { prepareCorpus, annotate } from './pipeline/annotate.js';
import { corpus, catalog, pick } from './pipeline/corpus.js';
import { compare } from './pipeline/compare.js';
import { prepareRelease, freezeRelease, verifyRelease } from './pipeline/release.js';
import { annotationWarnings } from './quality/inspect.js';
import { audit } from './quality/audit.js';
import { metrics } from './quality/metrics.js';
import { corpusCollisions } from './quality/collisions.js';
import { inspectGlossary } from './terms/inspect.js';
import { relationSummary } from './discourse/relations.js';
import { termCases } from './discourse/variants.js';
import { buildIndex } from './retrieval/index.js';
import { inspectOccurrences, concordance } from './retrieval/concordance.js';
import { search } from './retrieval/search.js';
import { reviewQueue } from './review/decisions.js';
import { neighboringTurns, prove } from './review/transcript-proof.js';
import { glossary, expect, InputError } from './io/shape.js';
import { loadJson, loadLines, writeJson } from './io/files.js';
import { evidenceBoard } from './retrieval/evidence-board.js';
import { changeReport } from './quality/change-report.js';
import { reviewReport } from './quality/review-report.js';
import { coverage } from './terms/coverage.js';
import { receipt, inventoryChanges } from './pipeline/inventory.js';
import { demo } from './demo/run.js';

const commands=[
  'demo','annotate','audit','warnings','compare','catalog','search','concordance','relations','review-queue',
  'proof','neighbors','occurrences','bundle','verify-bundle','metrics','glossary-report','term-cases','collisions',
  'release-preview','release','verify-release','evidence-board','change-report','review-report','coverage','receipt','inventory-changes',
];

function value(raw:string|undefined,label:string) {
  expect(raw,'missing_argument','缺少 '+label);
  return raw;
}

function file(raw:string|undefined,label:string) {
  return loadJson(value(raw,label));
}

function dispatch(args:string[]){
  const [command,...parts]=args;
  if(command==='demo'){
    expect(!parts.length,'unexpected_argument','demo 不需要参数');
    return demo();
  }
  if(command==='verify-release'){
    expect(parts.length===1,'unexpected_argument','verify-release 需要档案路径');
    return verifyRelease(file(parts[0],'档案包'));
  }
  if(command==='annotate' || command==='audit' || command==='warnings' || command==='compare' || command==='change-report'){
    expect(parts.length===(command==='change-report'?4:command==='compare'?3:2),'arguments','请提供词表和原材料路径');
    const vocabulary=glossary(file(parts[0],'词表'));
    const first=annotate(file(parts[1],'资料'),vocabulary);
    if(command==='annotate') return first;
    if(command==='warnings') return annotationWarnings(first);
    if(command==='audit') return audit(first,vocabulary);
    const next=annotate(file(parts[2],'新版资料'),vocabulary);
    expect(first.source.id===next.source.id,'different_sources','请比较同一份资料的两个版本');
    return command==='change-report'?changeReport(first,next,file(parts[3],'复查意见')):compare(first,next);
  }
  if(command==='collisions'){
    expect(parts.length===2,'arguments','请提供词表、原材料 JSONL 路径');
    const vocabulary=glossary(file(parts[0],'词表'));
    const editions=prepareCorpus(loadLines(value(parts[1],'资料集')),vocabulary);
    return corpusCollisions(editions,vocabulary);
  }
  expect(command && commands.includes(command),'command','可用命令 '+commands.join('、'));
  const vocabulary=glossary(file(parts[0],'词表'));
  const dataset=corpus(file(parts[1],'资料集'),vocabulary);
  const arg=(index:number,label:string)=>value(parts[index],label);
  switch(command){
    case 'catalog':
      return catalog(dataset,vocabulary);
    case 'search':
      return search(buildIndex(dataset.editions,dataset.reviews),file(parts[2],'检索条件'));
    case 'concordance':
      return concordance(dataset.editions,dataset.reviews,file(parts[2],'对读条件'));
    case 'receipt':
      return receipt(dataset,vocabulary);
    case 'inventory-changes':
      return inventoryChanges(dataset,vocabulary,file(parts[2],'前次目录收据'));
    case 'evidence-board':
      return evidenceBoard(buildIndex(dataset.editions,dataset.reviews),file(parts[2],'对读条件'));
    case 'coverage':
      return coverage(dataset.editions,vocabulary,parts[2]?file(parts[2],'覆盖条件'):{});
    case 'glossary-report':
      return inspectGlossary(vocabulary,dataset.editions,parts[2]?file(parts[2],'体检条件'):{});
    case 'term-cases':
      return termCases(dataset.editions,file(parts[2],'对读条件'));
    case 'release-preview':
      return prepareRelease(dataset,vocabulary,file(parts[2],'发布范围'));
    case 'release':
      return freezeRelease(dataset,vocabulary,file(parts[2],'签发条件'));
  }
  const {edition, log}=pick(dataset,arg(2,'资料编号'));
  switch(command){
    case 'relations':
      return relationSummary(edition,reviewedClaims(edition,log));
    case 'review-queue':
      return reviewQueue(edition,log);
    case 'review-report':
      return reviewReport(edition,log,parts[3]?file(parts[3],'复核报告条件'):{});
    case 'proof':
      return prove(edition,log,file(parts[3],'待核引文'));
    case 'neighbors':
      return neighboringTurns(edition,arg(3,'发言编号'));
    case 'occurrences':
      return inspectOccurrences(edition,arg(3,'发言编号'),arg(4,'词形'));
    case 'bundle':
      return bundle(edition,log,file(parts[3],'归档条件'));
    case 'verify-bundle':
      return verifyBundle(edition,log,file(parts[3],'归档卡片'));
    case 'metrics':
      return metrics(edition,log,file(parts[3],'评估样本'));
    default:
      throw new InputError('command','没有该办理入口');
  }
}

function main(){
  const input=process.argv.slice(2);
  const flag=input.indexOf('--out');
  const path=flag<0?undefined:value(input[flag+1],'输出文件');
  if(flag>=0){
    expect(flag===input.length-2,'arguments','请把 --out 放在命令结尾');
    input.splice(flag,2);
  }
  const output=dispatch(input);
  if(path) writeJson(path,output);
  else process.stdout.write(JSON.stringify(output,null,2)+'\n');
}

try { main(); }
catch(error){
  if(error instanceof InputError) {
    console.error(error.code+' '+error.message);
    process.exitCode=2;
  }else{
    console.error(error);
    process.exitCode=1;
  }
}
