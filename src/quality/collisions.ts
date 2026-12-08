import type { Edition, Glossary } from '../schema.js';
import { lexicalTerms, normalized } from '../text/projection.js';
import { rankMention } from '../terms/rank.js';
import { clauses } from '../text/clauses.js';
import { TermMatcher } from '../terms/match.js';

function signature(words:string[]){
  return [...new Set(words.map(normalized))].sort();
}

function jaccard(a:string[],b:string[]){
  const one=new Set(a);
  const two=new Set(b);
  const union=new Set([...one,...two]);
  const overlap=[...one].reduce((n,item)=>n+Number(two.has(item)),0);
  return {overlap,score:union.size?overlap/union.size:0};
}

export function corpusCollisions(editions:Edition[],vocab:Glossary,threshold=.75){
  const matcher=new TermMatcher(vocab);
  const groups=new Map<string,Array<{source:string;turn:string;speaker:string;start:number;text:string;words:string[];meanings:string[]}>>();
  for(const edition of editions){
    for(const turn of edition.turns){
      const pieces=clauses(turn.body);
      const scoped=matcher.find(turn.body).map(match=>rankMention(match,pieces,matcher.senses,edition.source.collection,''));
      for(const part of pieces){
        const anchored=scoped.filter(item=>item.form.start>=part.start && item.form.end<=part.end);
        const words=signature(lexicalTerms(part.text));
        if(words.length<4 || !anchored.length) continue;
        const meanings=signature(anchored.flatMap(item=>item.sense?[item.sense]:[]));
        for(const form of signature(anchored.map(item=>item.norm))){
          const pending=groups.get(form) ?? [];
          pending.push({source:edition.source.id,turn:turn.id,speaker:turn.speaker,start:part.start,text:part.text,words,meanings});
          groups.set(form,pending);
        }
      }
    }
  }
  const results=[];
  for(const [form, group] of groups){
    const compared=new Set<string>();
    for(let i=0;i<group.length;i++){
      const a=group[i];
      if(!a) continue;
      for(const b of group.slice(i+1)){
        if(a.source===b.source) continue;
        const identity=[a.source,a.turn,a.start,b.source,b.turn,b.start].join('/');
        if(compared.has(identity)) continue;
        compared.add(identity);
        const near=jaccard(a.words,b.words);
        if(near.score<threshold) continue;
        const diverged=a.meanings.join('|')!==b.meanings.join('|');
        results.push({form,score:near.score,shared:near.overlap,diverged,
          left:{...a,words:undefined},right:{...b,words:undefined}});
      }
    }
  }
  return results.sort((a,b)=>Number(b.diverged)-Number(a.diverged)||b.score-a.score||a.form.localeCompare(b.form,'zh'));
}
