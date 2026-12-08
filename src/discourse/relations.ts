import type { AnnotatedTurn, Claim, Edition, Span } from '../schema.js';
import { clauses, quotations } from '../text/clauses.js';
import { exactOccurrences } from '../text/projection.js';

export type Relation = 'uses'|'avoids'|'precedes'|'replaces';

export interface Edge {
  id: string;
  turn: string;
  relation: Relation;
  head: string;
  tail: string;
  fromClaim: string;
  toClaim: string;
  source: Span;
  marker: Span;
  voice: string;
}

const patterns:Array<{relation:Relation;words:string[];flip?:boolean;polarity:'positive'|'negative'}>=[
  {relation:'avoids',words:['不用','没有用','不采用'],polarity:'negative'},
  {relation:'uses',words:['采用','使用','配上','加进'],polarity:'positive'},
  {relation:'precedes',words:['再做','之后做','接着','然后'],polarity:'positive'},
  {relation:'replaces',words:['替代','换下'],polarity:'positive'},
  {relation:'replaces',words:['改用','换成'],flip:true,polarity:'positive'},
];

function commonVoice(a:Claim,b:Claim) {
  return a.attribution!=='unresolved' && b.attribution!=='unresolved' && a.attributedTo===b.attributedTo;
}

function voiceKey(body:string, claim:Claim){
  const mostInner=quotations(body).filter(q=>q.start<=claim.term.start && claim.term.end<=q.end)
    .sort((a,b)=>b.depth-a.depth)[0];
  return mostInner ? mostInner.start+':'+mostInner.end : 'outside';
}

function detect(body:string, left:Claim,right:Claim, part:Span) {
  if(!left.sense || !right.sense || left.sense===right.sense) return undefined;
  if(!commonVoice(left,right) || voiceKey(body,left)!==voiceKey(body,right)) return undefined;
  if(left.assertion!=='affirmed' || ['uncertain','question'].includes(right.assertion)) return undefined;
  const middle=body.slice(left.term.end,right.term.start);
  if(middle.length>30 || /[，,。！？；;？！]/u.test(middle)) return undefined;
  const found=patterns.flatMap(kind=>kind.words.flatMap(word=>
    exactOccurrences(middle,word,left.term.end).map(marker=>({marker,...kind}))))
    .sort((a,b)=>a.marker.start-b.marker.start || b.marker.text.length-a.marker.text.length);
  const choice=found[0];
  if(!choice) return undefined;
  if(choice.polarity==='positive' && right.assertion==='denied') return undefined;
  if(choice.polarity==='negative' && right.assertion!=='denied') return undefined;
  const first=choice.flip?right:left;
  const second=choice.flip?left:right;
  return {
    relation:choice.relation,head:first.sense as string,tail:second.sense as string,
    fromClaim:first.id,toClaim:second.id,marker:choice.marker,source:part,voice:left.attributedTo as string,
  };
}

export function relationsFor(turn:AnnotatedTurn, claims:Claim[]=turn.claims):Edge[] {
  const result:Edge[]=[];
  for(const part of clauses(turn.body)){
    if(part.mood==='question') continue;
    const inside=claims.filter(claim=>claim.term.start>=part.start && claim.term.end<=part.end)
      .sort((a,b)=>a.term.start-b.term.start);
    for(let i=1;i<inside.length;i++){
      const a=inside[i-1];
      const b=inside[i];
      if(!a || !b) continue;
      const match=detect(turn.body,a,b,part);
      if(match) result.push({...match,id:'edge-'+turn.id+'-'+match.marker.start,turn:turn.id});
    }
  }
  return result;
}

export function relationSummary(edition:Edition, reviewed:Map<string,Claim[]> = new Map()){
  const graph=edition.turns.flatMap(turn=>relationsFor(turn,reviewed.get(turn.id) ?? turn.claims));
  const result=new Map<string,{
    relation:Relation; head:string; tail:string; evidence:string[]; voices:string[];
  }>();
  for(const row of graph){
    const key=[row.relation,row.head,row.tail].join('/');
    const existing=result.get(key) ?? {relation:row.relation,head:row.head,tail:row.tail,evidence:[],voices:[]};
    existing.evidence.push(row.id);
    if(!existing.voices.includes(row.voice)) existing.voices.push(row.voice);
    result.set(key,existing);
  }
  const contradictions=[];
  const opposite=new Map<Relation,Relation>([['uses','avoids'],['avoids','uses']]);
  for(const row of result.values()){
    const rival=opposite.get(row.relation);
    if(!rival || row.relation==='avoids') continue;
    const found=result.get([rival,row.head,row.tail].join('/'));
    if(found) contradictions.push({head:row.head,tail:row.tail,for:row.evidence,against:found.evidence});
  }
  return {edition:edition.fingerprint,edges:graph,relations:[...result.values()],contradictions};
}
