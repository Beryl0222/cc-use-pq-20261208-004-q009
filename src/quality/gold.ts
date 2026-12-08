import type { Assertion, Edition, Span } from '../schema.js';
import { expect, fromOptions, id, list, object, only, span, text, unique } from '../io/shape.js';

export interface GoldMention {
  turn: string;
  span: Span;
  sense?: string;
  mode?: Assertion;
  voice?: string;
  outcome: 'tag'|'ignore';
}

export interface GoldQuery {
  id: string;
  input: unknown;
  expected: string[];
  forbid: string[];
  slice: string;
}

export interface Gold {
  edition: string;
  rows: GoldMention[];
  queries: GoldQuery[];
}

export function gold(raw:unknown, edition:Edition):Gold {
  const value=object(raw,'标注答案');
  only(value,['edition','rows','queries']);
  expect(value.edition===edition.fingerprint,'stale_gold','评估标注须绑定原文和词表');
  const rows=unique(list(value.rows,'人工标注',5000,1).map(input=>{
    const row=object(input,'位置标注');
    only(row,['turn','span','outcome','sense','mode','voice']);
    const part=id(row.turn,'发言编号');
    const turn=edition.source.turns.find(item=>item.id===part);
    expect(turn,'gold_turn','答案发言不存在');
    const outcome=fromOptions(row.outcome,['tag','ignore'],'标注类型');
    if(outcome==='ignore'){
      expect(row.sense===undefined && row.mode===undefined && row.voice===undefined,
        'gold_ignore','忽略项不能有义项、语气和归属');
    }
    return {
      turn:part,span:span(row.span,turn.body),outcome,
      sense:row.sense===undefined?undefined:id(row.sense,'义项'),
      mode:row.mode===undefined?undefined:fromOptions(row.mode,['affirmed','denied','uncertain','question'],'语气'),
      voice:row.voice===undefined?undefined:text(row.voice,'归属',60),
    };
  }),r=>r.turn+'/'+r.span.start+'/'+r.span.end,'金标位置');
  const queries=unique(list(value.queries ?? [],'检索样本',500).map(input=>{
    const row=object(input,'检索样本');
    only(row,['id','slice','input','expected','forbid']);
    const keys=(field:unknown,label:string)=>unique(list(field,label,100).map(key=>text(key,label,200)),key=>key,label);
    const expected=keys(row.expected,'相关结果');
    const forbid=keys(row.forbid,'约束结果');
    expect(!forbid.some(value=>expected.includes(value)),'gold_query_conflict','相关和禁止结果不能重叠');
    expect(expected.length || forbid.length,'gold_empty_query','检索样本须约定一个可观察结果');
    return {id:id(row.id,'检索项'),slice:id(row.slice,'场景类别'),input:row.input,expected,forbid};
  }),r=>r.id,'检索样本');
  return {edition:edition.fingerprint,rows,queries};
}
