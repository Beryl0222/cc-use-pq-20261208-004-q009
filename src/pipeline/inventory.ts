import { digest } from '../io/files.js';
import { expect, id, list, object, only, text, unique } from '../io/shape.js';
import { type Corpus, catalog } from './corpus.js';
import type { Glossary } from '../schema.js';

function checkHex(value:unknown,label:string){
  const candidate=text(value,label,64);
  expect(/^[0-9a-f]{64}$/.test(candidate),'fingerprint',label+'不是源码材料指纹');
  return candidate;
}

function read(raw:unknown){
  const material=object(raw,'旧目录收据');
  only(material,['label','vocabulary','index','sources','digest']);
  const {digest:written,...payload}=material;
  expect(checkHex(written,'收据指纹')===digest(payload),'inventory_changed','旧目录收据不能复核');
  const sources=unique(list(payload.sources,'原资料索引',1500,1).map(raw=>{
    const row=object(raw,'资料索引');
    only(row,['id','edition','review']);
    return {id:id(row.id,'资料编号'),edition:checkHex(row.edition,'原文版次'),review:checkHex(row.review,'复核指纹')};
  }),row=>row.id,'资料索引');
  return {label:id(payload.label,'资料集'),vocabulary:checkHex(payload.vocabulary,'词表'),
    index:checkHex(payload.index,'索引'),sources};
}

export function receipt(data:Corpus,vocab:Glossary){
  const current=catalog(data,vocab);
  const sources=current.editions.map(row=>({
    id:row.id,edition:row.edition,review:digest(data.reviews.get(row.edition) ?? []),
  }));
  const content={label:data.label,vocabulary:current.vocabularyDigest,index:current.index,sources};
  return {...content,digest:digest(content)};
}

export function inventoryChanges(data:Corpus,vocab:Glossary,input:unknown){
  const previous=read(input);
  const live=receipt(data,vocab);
  expect(previous.label===live.label,'different_corpus','收据属于另一份资料集');
  const older=new Map(previous.sources.map(row=>[row.id,row]));
  const newer=new Map(live.sources.map(row=>[row.id,row]));
  const ids=[...new Set([...older.keys(),...newer.keys()])].sort();
  const material=ids.map(id=>{
    const a=older.get(id);
    const b=newer.get(id);
    const kind: 'added'|'removed'|'reannotated'|'reviewed'|'unchanged'=!a?'added':!b?'removed':a.edition!==b.edition?'reannotated':
      a.review!==b.review?'reviewed':'unchanged';
    return {id,kind,previous:a,current:b};
  });
  const counts={added:0,removed:0,reannotated:0,reviewed:0,unchanged:0};
  for(const row of material) counts[row.kind]++;
  return {label:live.label,previousIndex:previous.index,index:live.index,changedIndex:previous.index!==live.index,
    vocabularyChanged:previous.vocabulary!==live.vocabulary,counts,entries:material,receipt:live.digest};
}
