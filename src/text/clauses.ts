import type { Span } from '../schema.js';

export interface Clause extends Span {
  sentence: number;
  mood: 'plain'|'question';
}

const punctuation=new Set(['，',',','。','.','！','!','？','?','；',';','\n']);
const endings=new Set(['。','.','！','!','？','?','\n']);
const pairs=new Map([['“','”'],['「','」'],['『','』'],['《','》'],['（','）'],['(',')']]);

function make(body:string,from:number,until:number,sentence:number,mood:Clause['mood']):Clause|undefined {
  const raw=body.slice(from,until);
  const left=raw.match(/^\s*/u)?.[0].length ?? 0;
  const right=raw.match(/\s*$/u)?.[0].length ?? 0;
  const start=from+left;
  const end=until-right;
  return end>start?{start,end,text:body.slice(start,end),sentence,mood}:undefined;
}

export function clauses(body:string):Clause[] {
  const result:Clause[]=[];
  const stack:string[]=[];
  let sentence=0;
  let from=0;
  const push=(until:number,mood:Clause['mood'])=>{
    const row=make(body,from,until,sentence,mood);
    if(row) result.push(row);
  };
  for(let i=0;i<body.length;i++){
    const char=body.charAt(i);
    const closer=pairs.get(char);
    if(closer) {stack.push(closer);continue;}
    if(stack.at(-1)===char){stack.pop();continue;}
    if(stack.length || !punctuation.has(char)) continue;
    if(char==='.' && /\d/u.test(body.charAt(i-1)) && /\d/u.test(body.charAt(i+1))) continue;
    const mood=char==='？'||char==='?'?'question':'plain';
    push(i,mood);
    if(endings.has(char)){
      if(mood==='question'){
        for(let j=result.length-1;j>=0 && result[j]?.sentence===sentence;j--){
          const previous=result[j];
          if(previous) previous.mood='question';
        }
      }
      sentence++;
    }
    from=i+1;
  }
  push(body.length,'plain');
  return result;
}

export interface Quotation extends Span {
  mark: string;
  depth: number;
  closed: boolean;
}

export function quotations(body:string):Quotation[] {
  const stack:Array<{mark:string;close:string;start:number;depth:number}>=[];
  const results:Quotation[]=[];
  const marks=new Map([['“','”'],['「','」'],['『','』']]);
  for(let i=0;i<body.length;i++){
    const char=body.charAt(i);
    const current=stack.at(-1);
    if(current?.close===char){
      stack.pop();
      const start=current.start+1;
      results.push({start,end:i,text:body.slice(start,i),mark:current.mark,depth:current.depth,closed:true});
    }else{
      const close=marks.get(char);
      if(close) stack.push({mark:char,close,start:i,depth:stack.length});
    }
  }
  for(const incomplete of stack){
    const start=incomplete.start+1;
    results.push({start,end:body.length,text:body.slice(start),mark:incomplete.mark,depth:incomplete.depth,closed:false});
  }
  return results.sort((a,b)=>a.start-b.start || b.end-a.end);
}
