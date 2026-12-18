// Shared by the portable backup and the transactional workspace. Only the
// material reference differs between the two representations.
function check(ok){if(!ok)throw Error('受験記録の回答を確認できません。');}
const list=value=>value==null?[]:Array.isArray(value)?[...value]:[value];
export function packRun(run,pack){
 const {slots,currentChoiceId,responses,version,...session}=run;
 return {...session,version:3,draft:list(currentChoiceId),
  responses:Object.fromEntries(Object.entries(responses).map(([id,v])=>[id,v===null?null:list(v)])),
  slots:slots.map(({attempt,...slot})=>({...slot,record:pack(attempt)}))};
}

export function unpackRun(run,unpack){
 const {slots,draft,responses,version,...session}=run;
 check(version===3&&Array.isArray(slots)&&Array.isArray(draft)&&responses&&typeof responses==='object'&&!Array.isArray(responses));
 const restored=slots.map(({record,...slot})=>({...slot,attempt:unpack(record)}));
 const byId=new Map(restored.map(slot=>[slot.id,slot]));
 function selection(slot,values){
  check(slot&&Array.isArray(values)&&values.length>0&&values.length<=20);
  if(slot.attempt.questionSnapshot.type==='multipleChoice')return [...values];
  check(values.length===1);
  return values[0];
 }
 return {...session,version:2,slots:restored,
  currentChoiceId:draft.length?selection(restored[session.currentIndex],draft):null,
  responses:Object.fromEntries(Object.entries(responses).map(([id,v])=>[id,v===null?null:selection(byId.get(id),v)]))};
}
