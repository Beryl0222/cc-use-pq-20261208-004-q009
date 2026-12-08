import { expect, fromOptions, id, integer, list, object, only, text, unique } from '../io/shape.js';
import type { Assertion } from '../schema.js';
import { lexicalTerms, normalized } from '../text/projection.js';

export interface Query {
  caption: string;
  terms: string[];
  phrases: string[];
  avoid: string[];
  collections: string[];
  senses: string[];
  voice?: string;
  modes: Assertion[];
  attribution: 'both'|'self'|'reported';
  max: number;
}

function words(input:string) {
  const tokens:Array<{value:string;phrase:boolean;exclude:boolean}>=[];
  for(const match of input.matchAll(/(-)?(?:"([^"\n]+)"|“([^”\n]+)”|([^\s"“”]+))/gu)){
    const phrase=match[2] ?? match[3];
    const raw=phrase ?? match[4] ?? '';
    const value=normalized(raw);
    if(value) tokens.push({value,phrase:phrase!==undefined,exclude:match[1]==='-'});
  }
  return tokens;
}

export function parseQuery(raw:unknown):Query {
  const input=typeof raw==='string'?{caption:raw}:object(raw,'检索条件');
  only(input,['caption','collections','senses','voice','modes','attribution','max']);
  const caption=input.caption===undefined?'':text(input.caption,'检索文字',500);
  const parsed=words(caption);
  const terms=[...new Set(parsed.filter(row=>!row.exclude).flatMap(row=>lexicalTerms(row.value)))];
  const phrases=[...new Set(parsed.filter(row=>!row.exclude && row.phrase).map(row=>row.value))];
  const avoid=[...new Set(parsed.filter(row=>row.exclude).map(row=>row.value))];
  const selections=(value:unknown,label:string)=>value===undefined?[]:
    unique(list(value,label,60).map(row=>id(row,label)),row=>row,label);
  const collections=selections(input.collections,'资料组');
  const senses=selections(input.senses,'义项');
  const voice=input.voice===undefined?undefined:text(input.voice,'引述归属',60);
  const modes=input.modes===undefined?['affirmed'] as Assertion[]:
    unique(list(input.modes,'语气',4,1).map(row=>fromOptions(row,['affirmed','denied','uncertain','question'],'语气')),
      row=>row,'语气');
  const attribution=input.attribution===undefined?'both':
    fromOptions(input.attribution,['both','self','reported'],'归属');
  expect(terms.length || senses.length || voice,'empty_query','须提供检索文本、义项或说话人');
  return {caption,terms,phrases,avoid,collections,senses,voice,modes,attribution,
    max:input.max===undefined?12:integer(input.max,1,100,'返回数量')};
}
