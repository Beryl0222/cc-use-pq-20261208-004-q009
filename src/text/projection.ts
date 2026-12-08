import type { Span } from '../schema.js';

export interface Glyph {
  char: string;
  start: number;
  end: number;
}

const segmenter=new Intl.Segmenter('zh',{granularity:'grapheme'});
const forms=new Map(Object.entries({
  '漆':'漆','紋':'纹','繡':'绣','線':'线','樣':'样','銀':'银','碗':'碗',
  '層':'层','摺':'折','針':'针','綠':'绿','藍':'蓝','說':'说','製':'制',
  '黃':'黄','紅':'红','邊':'边','舊':'旧','這':'这','對':'对','會':'会',
  '過':'过','後':'后','還':'还','搖':'摇','篩':'筛','壓':'压','曬':'晒',
  '網':'网','帶':'带','輪':'轮','裝':'装','飾':'饰','聽':'听','們':'们',
  '當':'当','兩':'两','種':'种','區':'区','選':'选','實':'实','據':'据',
}));

export function fold(chunk:string):string {
  return [...chunk.normalize('NFKC').toLowerCase()].map(c=>forms.get(c) ?? c).join('');
}

export function project(body:string, offset=0):Glyph[] {
  const result:Glyph[]=[];
  for(const token of segmenter.segment(body)){
    const start=offset+token.index;
    const end=start+token.segment.length;
    const normalized=fold(token.segment);
    if(/^\s+$/u.test(normalized)){
      const previous=result.at(-1);
      if(previous?.char===' ') previous.end=end;
      else result.push({char:' ',start,end});
      continue;
    }
    for(const char of normalized) result.push({char,start,end});
  }
  return result;
}

export function normalized(body:string):string {
  return project(body).map(unit=>unit.char).join('').trim();
}

export function toSpan(body:string, stream:Glyph[], from:number, until:number):Span {
  const first=stream[from];
  const last=stream[until-1];
  if(!first || !last || until<=from) throw new RangeError('投影片段无效');
  return {start:first.start,end:last.end,text:body.slice(first.start,last.end)};
}

export function exactOccurrences(body:string, needle:string, offset=0):Span[] {
  const wanted=[...normalized(needle)];
  if(!wanted.length) return [];
  const stream=project(body,offset);
  const source=offset ? ' '.repeat(offset)+body : body;
  const matches:Span[]=[];
  for(let i=0;i<=stream.length-wanted.length;i++){
    if(wanted.some((letter,j)=>stream[i+j]?.char!==letter)) continue;
    if(stream[i-1]?.start===stream[i]?.start ||
       (stream[i+wanted.length] && stream[i+wanted.length]?.end===stream[i+wanted.length-1]?.end)) continue;
    matches.push(toSpan(source,stream,i,i+wanted.length));
  }
  return matches;
}

export function lexicalTerms(raw:string):string[] {
  const input=normalized(raw);
  const result:string[]=[];
  for(const match of input.matchAll(/[\p{Script=Han}]+|[\p{L}\p{N}]+/gu)){
    const part=match[0];
    const glyphs=[...part];
    if(/^\p{Script=Han}/u.test(part)){
      result.push(...glyphs);
      for(let i=0;i<glyphs.length-1;i++) result.push(glyphs.slice(i,i+2).join(''));
    } else {
      result.push(part);
    }
  }
  return result;
}
