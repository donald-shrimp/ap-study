// Restrict the pool before deciding whether to resume, skip or start an item.
function studyPool(items, {
  scope={}, visited=[], available=()=>true, allowed=()=>true, defaultExamPartId
}={}) {
  const topics=scope.topicIds?.length ? scope.topicIds : scope.topicId ? [scope.topicId] : [];
  const parts=scope.examPartIds?.length ? scope.examPartIds : scope.examPartId ? [scope.examPartId] : [];
  const seen=new Set(visited),eligible=scope.examScope?new Set(scope.examScope.itemIds):null;
  return items.filter(item =>
    (!parts.length || parts.includes(item.examPartId || defaultExamPartId)) &&
    (!topics.length || topics.includes(item.topicId) || topics.includes(item.caseTopicId)) &&
    (!eligible||eligible.has(item.id)) && (!scope.packId || item.packId===scope.packId) &&
    !seen.has(item.id) && allowed(item) && available(item)
  );
}

export function studyQueue(items, options={}) {
  const pool=studyPool(items,options);
  if (options.scope?.examScope?.order==='number') {
    const position=new Map(options.scope.examScope.itemIds.map((id,i)=>[id,i]));
    return pool.sort((a,b)=>position.get(a.id)-position.get(b.id));
  }
  if (options.scope?.order==='number') {
    return pool.sort((a,b)=>(a.number??Infinity)-(b.number??Infinity)||a.id.localeCompare(b.id));
  }
  return options.compareRecommended ? pool.sort(options.compareRecommended) : pool;
}

// The caller decides which runs are resumable. Ranking operates on materials,
// never on individual fields within a case or on a different exam's records.
export function queueEntry(queue, pending, {materialId, policy}) {
  if (!queue.length) return null;
  const ids=new Set(queue.map(item=>item.id));
  const latest=new Map();
  const newer=(a,b)=>!b || ((a.updatedAt||a.startedAt||'').localeCompare(b.updatedAt||b.startedAt||'') || a.id.localeCompare(b.id))>0;
  let recent;
  for (const run of pending) {
    const id=materialId(run);
    if (!ids.has(id)) continue;
    if (newer(run,latest.get(id))) latest.set(id,run);
    if (newer(run,recent)) recent=run;
  }
  let item=queue[0];
  switch (policy) {
    case 'resume-latest':
      if (recent) item=queue.find(q=>q.id===materialId(recent));
      break;
    case 'prefer-unpaused':
      item=queue.find(q=>!latest.has(q.id)) || item;
      break;
    case 'in-order': break;
    default: throw Error('出題順を確認してください。');
  }
  return {item, pending:latest.get(item.id)};
}

export function caseRecommendation(runs,{seed='cases'}={}){
 const latest=new Map();for(const r of runs)if(!latest.has(r.caseId)||latest.get(r.caseId).updatedAt<r.updatedAt)latest.set(r.caseId,r);
 const rank=c=>{const r=latest.get(c.id);if(!r)return 0;const es=Object.values(r.evaluations);return es.some(e=>e.outcome==='incorrect'||['partial','notYet','unsure'].includes(e.outcome))?1:2;};
 const hash=s=>{let h=2166136261;for(const c of s)h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0;};
 return (a,b)=>rank(a)-rank(b)||String(latest.get(a.id)?.updatedAt||'').localeCompare(String(latest.get(b.id)?.updatedAt||''))||hash(seed+':'+a.id)-hash(seed+':'+b.id)||a.id.localeCompare(b.id);
}
export function validCaseScope(s,qualification,index=[]){
 const hasTopic=id=>qualification.topics.some(t=>t.id===id)||qualification.cases?.topics?.some(t=>t.id===id);
 const keys=['examPartId','topicId','topicIds','packId','order','sessionId','returnView'];
 if(!s||typeof s!=='object'||Array.isArray(s)||!Object.keys(s).every(k=>keys.includes(k)))return false;
 return (s.returnView===undefined||s.returnView==='planning'||
    s.returnView==='materials'&&s.packId===null&&s.order==='recommended'&&s.topicId===null&&s.topicIds?.length===0)
   &&qualification.examParts.some(p=>p.id===s.examPartId&&p.unit==='cases')
   &&['recommended','number'].includes(s.order)
   &&typeof s.sessionId==='string'&&/^[\w-]{1,100}$/.test(s.sessionId)
   &&(s.topicId===null||hasTopic(s.topicId))
   &&Array.isArray(s.topicIds)&&s.topicIds.length<=100
   &&new Set(s.topicIds).size===s.topicIds.length&&s.topicIds.every(hasTopic)
   &&(s.packId===null||index.some(e=>e.packId===s.packId))
   &&(s.order!=='number'||!!s.packId);
}
