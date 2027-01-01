import test from 'node:test';
import assert from 'node:assert/strict';
import {ordinaryRecords,studyActivity,recentWeeks,recoveredQuestions,caseTrend} from '../src/domain/study-records.js';
import {activeTab} from '../src/domain/session-navigation.js';
import {caseTrendHTML,studyRecordsHTML} from '../src/ui/study-records.js';
import {dailyStudyHTML} from '../src/ui/study-panels.js';

test('ホームは予定の残りを優先し、学習前・最初の1題・予定の達成を区別する',()=>{
 assert.equal(dailyStudyHTML(0),'');
 assert.match(dailyStudyHTML(1,'題'),/今日は<strong>1<\/strong>題！.*いいスタート/s);
 assert.match(dailyStudyHTML(12),/コツコツ/);
 assert.match(dailyStudyHTML(12,'問',0,true),/復習までやり切りましたね/);
 const remaining=dailyStudyHTML(9,'問',3,true);
 assert.match(remaining,/あと<strong>3<\/strong>問/);
 assert.doesNotMatch(remaining,/やり切りました|今日は/);
});

const at='2026-12-30T03:00:00.000Z',timeZone='Asia/Tokyo';
const materials=[{id:'a',topicId:'one'},{id:'b',topicId:'two'}];
const attempt=(id,questionId,status,completedAt)=>({id,questionId,status,completedAt,qualificationId:'sample',questionSnapshot:{examPartId:'single'}});
test('最新の自力正解、異なる問題数、週の回数と暦日の境界は独立',()=>{
 const records=[
  attempt('first','a','incorrect','2026-11-01T00:00:00Z'),
  attempt('again','a','correct','2026-12-27T15:00:00Z'),
  attempt('old','retired','assisted','2026-12-27T14:59:00Z'),
  attempt('future','b','correct','2026-12-30T04:00:00Z'),
  attempt('pending','b','postponed',null),
  {...attempt('test','b','incorrect',at),diagnosticRunId:'diagnostic'},
  {...attempt('other','b','correct',at),qualificationId:'other'},
  {...attempt('part','b','correct',at),questionSnapshot:{examPartId:'different'}}
 ];
 const scoped=ordinaryRecords(records,{id:'sample'},'single');
 const data=studyActivity({records:scoped,materials,timeZone,at});
 assert.equal(data.done,1);
 assert.equal(data.total,2);
 assert.equal(data.events.length,3);
 assert.equal(data.fields.get('two').done,0);
 assert.equal(data.week,1);
 assert.equal(recoveredQuestions(data),1);
 assert.deepEqual(recentWeeks(data).slice(-2).map(w=>w.total),[1,1]);
 assert.equal(recentWeeks(data).at(-1).days.at(-1).count,null);
 const retry=attempt('retry','a','assisted',at);
 assert.equal(recoveredQuestions(studyActivity({records:[retry,...scoped],materials,timeZone,at})),0);
});

test('大問の最新評価を週ごとに比較し、途中・部分終了・自己評価待ちを完了数から除く',()=>{
 const run=(id,day,outcome,status='completed')=>({id,caseId:'a',kind:'case',material:{topicId:'one',items:[{fields:[{id:'a'},{id:'b'}]}]},
  progress:{status},completedAt:'2026-12-'+day+'T00:00:00Z',responses:{},
  evaluations:{a:{source:'automatic',outcome:'correct'},b:{source:'self',outcome}}});
 const records=[run('new',29,'meets'),run('old',12,'partial'),...['in_progress','partially_completed','awaiting_evaluation'].map(status=>run(status,30,'unsure',status))];
 const data=studyActivity({records,materials,timeZone,at,unit:'組'});
 const points=caseTrend(data,q=>q.topicId);
 assert.equal(data.done,1);
 assert.equal(data.events.length,2);
 assert.equal(points.at(-2).overall.self.partial,1);
 assert.equal(points.at(-1).overall.self.partial,0);
 assert.equal(points.at(-1).fields.get('one').self.meets,1);
 assert.deepEqual(points.at(-1).overall.automatic,{correct:1,count:1});
 assert.match(caseTrendHTML(points),/一部足りない/);
 assert.match(studyRecordsHTML({activity:data}),/2組/);
});

test('受験・検索と記録からの閲覧はタブを区別する',()=>{
 for(const view of ['diagnostics','mocks','materials','review','packs'])assert.equal(activeTab(view),'topics');
 assert.equal(activeTab('diagnostic',{record:true}),'history');
 assert.equal(activeTab('planning'),'home');
});

test('少数の完了・未完了を丸めて0%・100%と表示しない',()=>{
 const records=[attempt('one','a','correct',at)];
 const activity=studyActivity({records,materials,timeZone,at});
 assert.match(studyRecordsHTML({activity:{...activity,total:800}}),/1%未満/);
 assert.match(studyRecordsHTML({activity:{...activity,done:799,total:800}}),/99%超/);
});
