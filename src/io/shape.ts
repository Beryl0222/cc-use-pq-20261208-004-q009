import type { Glossary, Sense, Span, Transcript } from '../schema.js';

export class InputError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

export function expect(test: unknown, code: string, message: string): asserts test {
  if (!test) throw new InputError(code,message);
}

export function object(value: unknown, label = '材料'): Record<string, unknown> {
  expect(value !== null && typeof value === 'object' && !Array.isArray(value), 'record', label + '须为对象');
  return value as Record<string,unknown>;
}

export function only(data: Record<string,unknown>, keys: readonly string[]): void {
  for (const key of Object.keys(data)) expect(keys.includes(key),'unknown_field','未知字段 ' + key);
}

export function text(value:unknown,label:string,max:number, allowNewlines=false):string {
  expect(typeof value==='string' && value.trim().length>0 && value.length<=max,'text',label+'长度无效');
  expect(!(allowNewlines ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/ : /[\u0000-\u001f]/).test(value),
    'text_control',label+'含无效控制字符');
  return value;
}

export function id(value:unknown,label:string):string {
  const name=text(value,label,80);
  expect(/^[a-z0-9][a-z0-9-]*$/.test(name),'id',label+'须使用短编号');
  return name;
}

export function list(value:unknown,label:string,max:number,min=0):unknown[] {
  expect(Array.isArray(value) && value.length>=min && value.length<=max,'list',label+'数量无效');
  return value as unknown[];
}

export function integer(value:unknown,min:number,max:number,label:string):number {
  expect(typeof value==='number' && Number.isSafeInteger(value) && value>=min && value<=max,'number',label+'越界');
  return value;
}

export function unique<T>(values:T[], key:(value:T)=>string, label:string):T[] {
  const keys=new Set<string>();
  for(const value of values){
    const current=key(value);
    expect(!keys.has(current),'duplicate',label+'重复 '+current);
    keys.add(current);
  }
  return values;
}

export function fromOptions<const T extends readonly string[]>(value:unknown, all:T,label:string):T[number] {
  expect(typeof value==='string' && all.some(item=>item===value),'option',label+'选择无效');
  return value as T[number];
}

export function transcript(raw:unknown):Transcript {
  const value=object(raw,'转录');
  only(value,['id','title','collection','locale','turns']);
  return {
    id:id(value.id,'资料编号'),
    title:text(value.title,'资料名',120),
    collection:id(value.collection,'资料组'),
    locale:fromOptions(value.locale,['zh-Hans','zh-Hant','mixed'],'书写形式'),
    turns:unique(list(value.turns,'发言轮',600,1).map(entry=>{
      const row=object(entry,'发言');
      only(row,['id','speaker','body']);
      return {id:id(row.id,'发言编号'),speaker:text(row.speaker,'说话人',60),body:text(row.body,'正文',6000,true)};
    }),row=>row.id,'发言编号'),
  };
}

function strings(value:unknown,label:string,min=0) {
  return unique(list(value,label,80,min).map(item=>text(item,label,80)),item=>item,label);
}

export function glossary(raw:unknown):Glossary {
  const value=object(raw,'词表');
  only(value,['version','senses']);
  const senses=unique(list(value.senses,'义项',800,1).map(entry=>{
    const row=object(entry,'义项');
    only(row,['id','label','kind','forms','positive','negative','collections']);
    const sense:Sense={
      id:id(row.id,'义项编号'),label:text(row.label,'义项名',100),
      kind:fromOptions(row.kind,['material','process','motif','tool','product'],'类型'),
      forms:strings(row.forms,'写法',1),positive:strings(row.positive,'支持词'),
      negative:strings(row.negative,'反向词'),collections:strings(row.collections,'资料组'),
    };
    expect(!sense.positive.some(word=>sense.negative.includes(word)),'cue_conflict','同一词不能既支持又反向');
    sense.collections.forEach(name=>id(name,'资料组'));
    return sense;
  }),sense=>sense.id,'义项编号');
  return {version:id(value.version,'词表版本'),senses};
}

export function span(value:unknown, body:string):Span {
  const row=object(value,'引文');
  only(row,['start','end','text']);
  const start=integer(row.start,0,body.length,'起点');
  const end=integer(row.end,start+1,body.length,'终点');
  const splits=(at:number)=>at>0 && at<body.length && /[\udc00-\udfff]/.test(body.charAt(at));
  expect(!splits(start) && !splits(end),'span_boundary','不能切开字符');
  expect(row.text===body.slice(start,end),'span_text','片段须对应原文');
  return {start,end,text:row.text as string};
}
