import {questionData,restoreQuestion,validateQuestionData} from '../domain/question-record.js';

export function toRecord(a){
 return {format:'hitomon-learning-record',version:2,...questionData(a)};
}
// The v2 wire shape requires defaults for device-only fields. Entry scope
// and deferrals already travel in the separate learning-settings channel.
export function outgoingRecord(record){
 const {status,confidence,topic,topicId}=record.progress;
 return {format:'hitomon-learning-record',version:2,...record,progress:{status,confidence,topic,...(topicId!==undefined?{topicId}:{}),scrollY:0,readingNote:''}};
}
function unpack(r){
 if(r?.format!=='hitomon-learning-record'||r.version!==2)throw Error('学習記録の版を確認できません。');
 const {format,version,...data}=r;
 return data;
}
export function fromRecord(r){return restoreQuestion(unpack(r));}
export function validateRecord(r){validateQuestionData(unpack(r));return r;}
