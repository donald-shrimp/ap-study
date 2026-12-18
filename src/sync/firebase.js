import {writeRecord} from './document-write.js';
import {encodeResource} from '../v2/resources.js';
import * as sdk from '../../assets/vendor/firebase.js';
import {firebaseConfig} from './config.js';
import {validateRecord} from '../v2/records.js';

const stable=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const resultKey=payload=>{const {assistance,updatedAt,progress,...result}=payload;return stable({...result,assistance:{answerViewedBefore:assistance.answerViewedBefore}});};

export async function recoverResourceWrite(error,item,readCurrent,authorize){
 if(!String(error.code).includes('permission-denied'))throw error;
 authorize();let fresh;
 try{fresh=await readCurrent();}catch{throw error;}
 authorize();
 if(fresh?.operationId===item.operationId)return {remote:fresh};
 if(fresh&&fresh.revision>item.remoteRevision)return {conflict:true,remote:fresh};
 throw error;
}

export function createFirebaseClient(){
 const app=sdk.initializeApp(firebaseConfig),auth=sdk.getAuth(app);
 // Long polling also works behind proxies and avoids an idle streaming read.
 const db=sdk.initializeFirestore(app,{experimentalForceLongPolling:true});
 if(['localhost','127.0.0.1'].includes(location.hostname)&&new URL(location.href).searchParams.get('firebase-emulator')==='1'){
  sdk.connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});
  sdk.connectFirestoreEmulator(db,'127.0.0.1',8080);
 }
 const path=(uid,qualificationId)=>sdk.collection(db,'users',uid,'qualifications',qualificationId,'attemptsV2');
 function authorize(uid){if(auth.currentUser?.uid!==uid)throw new Error('同期するアカウントが変わりました。');}
 return {
  observe:callback=>sdk.onAuthStateChanged(auth,callback),
  login:()=>sdk.signInWithPopup(auth,new sdk.GoogleAuthProvider()),
  logout:()=>sdk.signOut(auth),
  async pullDocuments(uid,qualificationId,cursor,collectionName='resourcesV2'){
   authorize(uid);const ref=sdk.collection(db,'users',uid,'qualifications',qualificationId,collectionName),constraints=[sdk.orderBy('updatedAt'),sdk.orderBy('__name__'),sdk.limit(25)];
   if(cursor)constraints.splice(2,0,sdk.startAfter(new sdk.Timestamp(cursor.seconds,cursor.nanoseconds),cursor.id));
   const page=await sdk.getDocsFromServer(sdk.query(ref,...constraints));authorize(uid);
   const rows=page.docs.map(d=>({id:d.id,...d.data()})),last=page.docs.at(-1);
   return {rows,cursor:last?{seconds:last.data().updatedAt.seconds,nanoseconds:last.data().updatedAt.nanoseconds,id:last.id}:cursor,more:rows.length===25};
  },
  async pushDocument(uid,qualificationId,item,collectionName='resourcesV2'){
   authorize(uid);const ref=sdk.doc(db,'users',uid,'qualifications',qualificationId,collectionName,item.id);
   try{return await sdk.runTransaction(db,async tx=>{
    authorize(uid);const existing=await tx.get(ref),old=existing.exists()?{id:existing.id,...existing.data()}:null;
    if(old?.operationId===item.operationId)return {remote:old};
    if((old?.revision||0)!==item.remoteRevision)return {conflict:true,remote:old};
    const value={version:2,kind:item.kind,revision:item.remoteRevision+1,operationId:item.operationId,deviceId:item.deviceId,payload:encodeResource(item.kind,item.payload),updatedAt:sdk.serverTimestamp()};
    writeRecord(tx,ref,old,value);return {remote:{id:item.id,...value}};
   });}catch(error){
    // Revision Rules may reject a transaction that raced another commit before
    // its precondition is evaluated. Distinguish this from missing permissions
    // without retrying or overwriting the newly committed document.
    return recoverResourceWrite(error,item,async()=>{const current=await sdk.getDocFromServer(ref);return current.exists()?{id:current.id,...current.data()}:null;},()=>authorize(uid));
   }
  },
  pullPersonal(uid,qualificationId,cursor){return this.pullDocuments(uid,qualificationId,cursor,'personalV2');},
  pushPersonal(uid,qualificationId,item){return this.pushDocument(uid,qualificationId,item,'personalV2');},
  pullCards(uid,qualificationId,cursor){return this.pullDocuments(uid,qualificationId,cursor,'cardsV2');},
  async pushCard(uid,qualificationId,item){
   authorize(uid);const ref=sdk.doc(db,'users',uid,'qualifications',qualificationId,'cardsV2',item.id);
   return sdk.runTransaction(db,async tx=>{
    authorize(uid);const existing=await tx.get(ref);
    if(existing.exists()){const old={id:existing.id,...existing.data()};if(old.kind!==item.kind||stable(old.payload)!==stable(item.payload))throw new Error('同じIDの異なる単語帳記録があります。');return {remote:old};}
    const value={version:2,kind:item.kind,revision:1,operationId:item.id,deviceId:item.deviceId,payload:item.payload,updatedAt:sdk.serverTimestamp()};tx.set(ref,value);return {remote:{id:item.id,...value}};
   });
  },
  pullLearning(uid,qualificationId,cursor){return this.pullDocuments(uid,qualificationId,cursor,'learningV2');},
  pushLearning(uid,qualificationId,item){return this.pushDocument(uid,qualificationId,item,'learningV2');},
  async pull(uid,qualificationId,cursor){
   authorize(uid);const constraints=[sdk.orderBy('updatedAt'),sdk.orderBy('__name__'),sdk.limit(100)];
   if(cursor)constraints.splice(2,0,sdk.startAfter(new sdk.Timestamp(cursor.seconds,cursor.nanoseconds),cursor.id));
   const page=await sdk.getDocsFromServer(sdk.query(path(uid,qualificationId),...constraints));authorize(uid);
   const rows=page.docs.map(d=>({id:d.id,...d.data()})),last=page.docs.at(-1);
   return {rows,cursor:last?{seconds:last.data().updatedAt.seconds,nanoseconds:last.data().updatedAt.nanoseconds,id:last.id}:cursor,more:rows.length===100};
  },
  async push(uid,qualificationId,item){
   authorize(uid);validateRecord(item.payload);const ref=sdk.doc(path(uid,qualificationId),item.id);
   return sdk.runTransaction(db,async tx=>{
    authorize(uid);const current=await tx.get(ref),remote=current.exists()?current.data():null;
    const sameResult=remote&&remote.payload.evaluation&&item.payload.evaluation&&resultKey(remote.payload)===resultKey(item.payload);
    if(sameResult&&item.payload.assistance.hintCount>remote.payload.assistance.hintCount){
     const revision=Math.max(remote.revision,item.revision)+1;
     writeRecord(tx,ref,remote,{...remote,revision,operationId:`${item.id}:${revision}`,payload:{...remote.payload,assistance:item.payload.assistance,updatedAt:item.payload.updatedAt},updatedAt:sdk.serverTimestamp()});return 'ack';
    }
    if(remote?.deviceId!==undefined&&remote.deviceId!==item.deviceId)return 'fork';
    if(remote&&remote.revision>=item.revision)return 'ack';
    writeRecord(tx,ref,remote,{version:2,deviceId:item.deviceId,revision:item.revision,operationId:item.operationId,payload:item.payload,updatedAt:sdk.serverTimestamp()});return 'stored';
   });
  }
 };
}
