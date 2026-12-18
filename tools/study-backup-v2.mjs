// Only offline conversion tools read or write the old study file.
import {toRecord,fromRecord} from '../src/v2/records.js';
import {encodeResource,decodeResource} from '../src/v2/resources.js';
function encodeWorkspaceBackup(value){if(!value)return value;return {...value,runs:value.runs.map(r=>encodeResource(r.mode==='mock'?'mock':'diagnostic',r))};}
function decodeWorkspaceBackup(value){if(!value)return value;if(value.version!==2)throw Error('旧形式の計画・受験記録は変換ツールで変換してください。');return {...value,runs:value.runs.map(r=>decodeResource(r.mode==='mock'?'mock':'diagnostic',r))};}

export function encodeState(s){const {attempts,...rest}=s;return {...rest,format:'hitomon-study-state',version:2,records:attempts.map(toRecord),...(rest.workspaceBackup?{workspaceBackup:encodeWorkspaceBackup(rest.workspaceBackup)}:{})};}
export function decodeState(s){if(s?.format!=='hitomon-study-state'||s.version!==2||!Array.isArray(s.records))throw Error('新形式のバックアップではありません。');const {records,format,...rest}=s;return {...rest,attempts:records.map(fromRecord),...(rest.workspaceBackup?{workspaceBackup:decodeWorkspaceBackup(rest.workspaceBackup)}:{})};}
