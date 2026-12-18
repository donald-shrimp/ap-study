// Only these fixed field paths can be patched. Values may contain arbitrary
// IDs; replace each changed map as a whole instead of building paths from IDs.
const assessment=['responses','currentResponse','status','currentIndex','completedAt'];
const mutable=new Map([
 ['diagnostic',assessment],['mock',assessment],
 ['case',['responses','evaluations','assistance','progress','updatedAt','completedAt']],
 ['question',['response','evaluation','assistance','progress','updatedAt']]
]);

function equal(a,b){
 if(a===b)return true;
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
 const keys=Object.keys(a);
 return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]));
}

// The caller already read this revision in the same Firestore transaction.
// An unfamiliar shape or changed fixed field must go through the original
// full write and Rules checks, never get silently dropped by a partial write.
export function writeRecord(tx,ref,previous,next){
 const {payload,...header}=next,fields=mutable.get(next.kind??payload.kind);
 const old=previous?.payload;
 if(!fields||!old||Object.keys(old).some(k=>!Object.hasOwn(payload,k)))return tx.set(ref,next);
 const patch={...header};
 for(const [key,value] of Object.entries(payload)){
  if(Object.hasOwn(old,key)&&equal(old[key],value))continue;
  if(!fields.includes(key))return tx.set(ref,next);
  patch['payload.'+key]=value;
 }
 return tx.update(ref,patch);
}
