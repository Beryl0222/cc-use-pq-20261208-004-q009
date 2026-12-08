import type { Glossary, Match, Sense } from '../schema.js';
import { expect } from '../io/shape.js';
import { normalized, project, toSpan } from '../text/projection.js';

interface Trie {
  next: Map<string,Trie>;
  senses: Set<string>;
}

function node():Trie {
  return {next:new Map(),senses:new Set()};
}

export class TermMatcher {
  private readonly root=node();
  readonly senses: Map<string,Sense>;

  constructor(glossary:Glossary){
    this.senses=new Map(glossary.senses.map(sense=>[sense.id,sense]));
    for(const sense of glossary.senses){
      const variants=new Set(sense.forms.map(normalized));
      expect(!variants.has(''),'empty_form','术语写法归一后不能为空');
      const negative=new Set(sense.negative.map(normalized));
      expect(!sense.positive.some(cue=>negative.has(normalized(cue))),'cue_conflict','归一后的提示词冲突');
      for(const form of variants){
        let branch=this.root;
        for(const char of form){
          let child=branch.next.get(char);
          if(!child){child=node();branch.next.set(char,child);}
          branch=child;
        }
        branch.senses.add(sense.id);
      }
    }
  }

  find(body:string):Match[]{
    const input=project(body);
    const matches:Match[]=[];
    for(let start=0;start<input.length;start++){
      const point=input[start];
      if(!point || (start>0 && input[start-1]?.start===point.start)) continue;
      let branch=this.root;
      let longest:Match|undefined;
      let last=start;
      const leading=input[start-1]?.char ?? '';
      for(let end=start;end<input.length;end++){
        const glyph=input[end];
        const child=glyph && branch.next.get(glyph.char);
        if(!child) break;
        branch=child;
        if(!branch.senses.size || input[end+1]?.end===glyph.end) continue;
        const trailing=input[end+1]?.char ?? '';
        if((/[a-z0-9]/u.test(point.char) && /[a-z0-9]/u.test(leading))
          || (/[a-z0-9]/u.test(glyph.char) && /[a-z0-9]/u.test(trailing))) continue;
        longest={form:toSpan(body,input,start,end+1),
          norm:input.slice(start,end+1).map(g=>g.char).join(''),
          candidates:[...branch.senses].sort()};
        last=end;
      }
      if(longest){matches.push(longest);start=last;}
    }
    return matches;
  }
}
