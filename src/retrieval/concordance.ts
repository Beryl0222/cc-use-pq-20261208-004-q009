import type { Edition, EffectiveClaim } from '../schema.js';
import { expect, fromOptions, id, integer, list, object, only } from '../io/shape.js';
import { reviewedClaims } from '../review/cited.js';
import { exactOccurrences } from '../text/projection.js';
import { clip } from './index.js';

interface Row {
  edition: string;
  source: string;
  title: string;
  collection: string;
  turn: string;
  body: string;
  claim: EffectiveClaim;
}

function line(row:Row, around:number) {
  const show=clip(row.body,row.claim.term,around);
  return {source:row.source,edition:row.edition,collection:row.collection,title:row.title,
    turn:row.turn,sense:row.claim.sense,speaker:row.claim.speaker,voice:row.claim.attributedTo,
    assertion:row.claim.assertion,anchor:row.claim.term,context:row.claim.context,
    left:show.text.slice(0,show.focus.start),center:row.claim.term.text,right:show.text.slice(show.focus.end),
    reviews:row.claim.decisions};
}

export function concordance(editions:Edition[], logs:Map<string,unknown[]>, raw:unknown) {
  const data=object(raw,'一致索引条件');
  only(data,['sense','group','size','start','around','include']);
  const sense=id(data.sense,'义项');
  const group=fromOptions(data.group ?? 'collection',['collection','voice','form'],'分类');
  const modes=data.include===undefined?
    ['affirmed','denied']:list(data.include,'语气',4,1).map(row=>fromOptions(row,['affirmed','denied','uncertain','question'],'语气'));
  const size=data.size===undefined?20:integer(data.size,1,200,'页大小');
  const around=data.around===undefined?18:integer(data.around,0,50,'上下文长度');
  const start=data.start===undefined?0:integer(data.start,0,1_000_000,'起项');
  const rows=editions.flatMap(edition=>{
    const reviewed=reviewedClaims(edition,logs.get(edition.fingerprint) ?? []);
    return edition.turns.flatMap(turn=>(reviewed.get(turn.id) ?? []).filter(claim=>
      claim.sense===sense && claim.attributedTo && modes.includes(claim.assertion)).map(claim=>({
      edition:edition.fingerprint,source:edition.source.id,title:edition.source.title,collection:edition.source.collection,
      turn:turn.id,body:turn.body,claim,
    })));
  });
  const groups=new Map<string,{key:string;count:number;self:number;reported:number;denied:number}>();
  const grouping=(row:Row)=>group==='collection'?row.collection:group==='voice'?row.claim.attributedTo ?? '?':row.claim.term.text;
  for(const row of rows){
    const key=grouping(row);
    const current=groups.get(key) ?? {key,count:0,self:0,reported:0,denied:0};
    current.count++;
    if(row.claim.attribution==='self') current.self++;
    if(row.claim.attribution==='reported') current.reported++;
    if(row.claim.assertion==='denied') current.denied++;
    groups.set(key,current);
  }
  rows.sort((a,b)=>grouping(a).localeCompare(grouping(b),'zh')||a.source.localeCompare(b.source)
    || a.turn.localeCompare(b.turn)||a.claim.term.start-b.claim.term.start);
  return {sense,group,total:rows.length,start,groups:[...groups.values()].sort((a,b)=>b.count-a.count || a.key.localeCompare(b.key,'zh')),
    entries:rows.slice(start,start+size).map(row=>line(row,around)),next:start+size<rows.length?start+size:undefined};
}

export function inspectOccurrences(edition:Edition, from:unknown, phrase:unknown) {
  const turn=edition.turns.find(row=>row.id===from);
  expect(turn,'unknown_turn','发言轮不存在');
  expect(typeof phrase==='string' && phrase.trim() && phrase.length<=80,'invalid_phrase','写法长度无效');
  return exactOccurrences(turn.body,phrase).map(span=>({
    span, matched:turn.mentions.filter(row=>row.form.start<span.end && span.start<row.form.end).map(row=>row.id),
  }));
}
