import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {writtenHeading,writtenPrompt} from '../src/ui/written-prompt.js';

test('教材の資格・科目・設問のIDを差し替えても大問の見出しと設問文は変わらない',()=>{
 const read=p=>JSON.parse(readFileSync(new URL('../'+p,import.meta.url),'utf8'));
 for(const [id,bank] of [['ap','written'],['fp2','practical']]){
  const {index}=read('data/qualifications/'+id+'/manifest.json').cases;
  for(const c of read('content/'+id+'/'+bank+'-cases.json')){
   const meta=index.find(entry=>entry.caseId===c.id);
   const other={...c,qualificationId:'other',examPartId:'newPart',id:'newCase'};
   assert.deepEqual(writtenHeading(other,meta),writtenHeading(c,meta));
   for(const item of c.items)assert.deepEqual(writtenPrompt(other,{...item,id:'newItem'}),writtenPrompt(c,item));
  }
 }
});

test('本文がある単独設問でのみ重複した操作を省き、数値の対象と問いの向きを残す',()=>{
 const item={label:'設問1',fields:[{label:'運用利回り',numeric:{unit:'％'}}],prompt:'運用利回りを％で答える。'};
 const material={body:'資料を用いて運用利回りを求めよ。',items:[item]};
 assert.deepEqual(writtenPrompt(material,item),{heading:'運用利回り',prompt:''});
 assert.equal(writtenPrompt({...material,body:' '},item).prompt,item.prompt);
 assert.deepEqual(writtenPrompt({...material,items:[item,item]},item),{heading:item.label,prompt:item.prompt});
 for(const prompt of ['最も不適切なものを選べ。','原本の4択から1つ選ぶ。端数は切り上げる。']){
  assert.equal(writtenPrompt(material,{...item,prompt}).prompt,prompt);
 }
});

test('同じ問番号の定型見出しだけをまとめる',()=>{
 const material={title:'2026年公表 FP2級・日本FP協会実技 問2'};
 const meta={packLabel:'2026年5月公表',number:2};
 assert.deepEqual(writtenHeading(material,meta),{title:'2026年5月公表 · 問2',session:''});
 assert.equal(writtenHeading(material,{...meta,number:3}).title,material.title);
 assert.equal(writtenHeading({...material,title:'資産運用の計算'},meta).title,'資産運用の計算');
});
