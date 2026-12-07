/* ScoreGuard XLSX validation engine: no student names/IDs retained or transmitted.
 * Pure parsing/validation helpers are exposed as ScoreGuardExcelEngine for unit tests.
 */
"use strict";
const ScoreGuardExcelEngine=(()=>{
 const asText=x=>String(x??"").trim();
 const normalized=s=>asText(s).normalize("NFKC").replace(/Ⅱ/g,"II").replace(/Ⅲ/g,"III").replace(/\bii\b/gi,"II").replace(/[\s·ㆍ()（）*_\-./,:：]/g,"").toLowerCase();
 const n=x=>typeof x==="number"&&Number.isFinite(x)?x:typeof x==="string"&&/^-?\d+(?:\.\d+)?$/.test(x.trim())?Number(x):null;
 const colName=i=>{let r="";do{r=String.fromCharCode(65+i%26)+r;i=Math.floor(i/26)-1}while(i>=0);return r};
 const rowCells=(r=[])=>r.filter(v=>v!==null&&v!==undefined&&String(v).trim()!=="");
 const maxValue=v=>{const a=asText(v).match(/만\s*점\s*[:：]?\s*(\d+(?:\.\d+)?)/);return a?Number(a[1]):null};
 const findTitle=(rows)=>{const head=rows.slice(0,12).flat().map(asText).join(" ");const grade=head.match(/([123])\s*학년/);const klass=head.match(/([1-9])\s*반/);const dept=head.match(/(토탈미용과|보건간호과|[가-힣]{2,14}과)/);return {grade:grade?Number(grade[1]):null,classNumber:klass?Number(klass[1]):null,department:dept?dept[1]:"",label:(grade?grade[1]:"?")+"-"+(klass?klass[1]:"?")}};
 const findHeader=(rows)=>{
  const ranked=[];
  for(let i=0;i<Math.min(rows.length,50);i++){
   const a=rows[i]||[],cnt=a.filter(x=>maxValue(x)!==null).length;
   if(cnt>=1)ranked.push({r:i,count:cnt})
  }
  ranked.sort((a,b)=>b.count-a.count);return ranked[0]?.r??-1
 };
 function pickArea(areaName,max,group,areas){
  const key=normalized(areaName);
  if(!key)return {area:null,reason:"평가영역명 없음"};
  const exact=areas.filter(a=>normalized(a.area)===key);
  if(!exact.length)return {area:null,reason:"평가계획에서 영역명 찾지 못함"};
  const matched=exact.filter(a=>a.max===max);
  if(!matched.length)return {area:null,reason:"평가계획의 영역 만점과 Excel의 만점이 다름 ("+exact.map(a=>a.max).join("/")+"점)"};
  if(matched.length===1)return {area:matched[0],reason:"영역명·만점 일치"};
  const g=normalized(group);
  const narrowed=matched.filter(a=>g.includes(normalized(a.subject))||a.unit&&g.includes(normalized(a.unit)));
  if(narrowed.length===1)return {area:narrowed[0],reason:"영역명·만점·과목 일치"};
  return {area:null,reason:"동일 영역·만점이 여러 과목에 존재 — 수동 확인 필요",candidates:matched.map(a=>a.id)}
 }
 function parseMatrix(matrix,reference,source={file:"",sheet:"sheet1"}){
  if(!reference||!Array.isArray(reference.areas)||!reference.areas.length)throw Error("검증에 사용할 평가계획 기준이 없습니다.");
  const rows=matrix||[],head=findHeader(rows);
  if(head<2)throw Error("만점 행을 찾지 못했습니다. 수행평가 일람표 형식인지 확인하세요.");
  const areaRow=rows[head-1]||[],groups=rows[Math.max(0,head-3)]||[],headerRow=rows[Math.max(0,head-3)]||[];
  const maxCount=Math.max(...rows.map(r=>r?.length||0),0),colDefs=[];
  let group="";
  for(let c=0;c<maxCount;c++){
   const rawGroup=asText(groups[c]);if(rawGroup)group=rawGroup;
   const maximum=maxValue(rows[head]?.[c]);if(maximum===null)continue;
   const name=asText(areaRow[c]);
   const found=pickArea(name,maximum,group,reference.areas);
   colDefs.push({col:c,excelCol:colName(c),name,group,max:maximum,areaId:found.area?.id||"",subject:found.area?.subject||"",unit:found.area?.unit||"",matched:!!found.area,reason:found.reason,candidates:found.candidates||[]})
  }
  if(!colDefs.length)throw Error("만점이 적힌 수행평가 영역 열을 찾지 못했습니다.");
  let numberCol=0,totalCol=-1;
  for(let r=Math.max(0,head-4);r<head;r++){
   const row=rows[r]||[];
   for(let c=0;c<row.length;c++){
    const text=normalized(row[c]);
    if(text==="번호")numberCol=c;
    if(text==="합계"||text==="총계")totalCol=c;
   }
  }
  const cls=findTitle(rows),students=[],exclusions=[];
  let start=head+1;
  for(let r=start;r<rows.length;r++){
   const row=rows[r]||[],label=normalized(row[numberCol]);
   if(/^(응시생수|총점|평균|학과응시생수|학과총점|학과평균|누계|비고)/.test(label))break;
   const ordinal=n(row[numberCol]);
   if(ordinal===null||!Number.isInteger(ordinal)||ordinal<=0)continue;
   const values=colDefs.map(d=>({col:d.col,score:n(row[d.col]),raw:row[d.col],colLabel:d.excelCol}));
   const quit=values.filter(v=>/^(자퇴|전출|제적|퇴학|전학|미재학)$/.test(asText(v.raw))).length;
   if(quit>=Math.max(1,Math.ceil(colDefs.length*.5))){
    exclusions.push({classLabel:cls.label,excelRow:r+1,studentNumber:ordinal,reason:"학적 변동/자퇴 기록",file:source.file,sheet:source.sheet});
    continue
   }
   students.push({classLabel:cls.label,excelRow:r+1,studentNumber:ordinal,values,recordedTotal:totalCol<0?null:n(row[totalCol]),file:source.file,sheet:source.sheet})
  }
  const summaries={};
  for(let r=start;r<rows.length;r++){
   const tag=normalized((rows[r]||[])[numberCol]);
   if(["응시생수","총점","평균","학과응시생수","학과총점","학과평균"].includes(tag))summaries[tag]={row:r+1,values:rows[r]}
  }
  return {source:{...source,classLabel:cls.label,grade:cls.grade,department:cls.department},columns:colDefs,students,exclusions,summaries,totalCol,headerRow:head+1,range:{rows:rows.length,cols:maxCount}}
 }
 function allowedStatus(a,value){
  if(value===null)return {kind:"missing",label:"점수 누락",detail:"숫자가 없는 점수 칸"};
  if(value<0||value>a.max)return {kind:"invalid",label:"배점 불일치",detail:"0점 미만 또는 만점 초과"};
  if((a.allowed||[]).some(x=>Math.abs(x-value)<1e-7))return {kind:"ok",label:"정상",detail:"항목별 허용 점수에 포함"};
  if(a.base!==null&&a.base!==undefined&&Math.abs(value-(a.base-1))<1e-7)return {kind:"exception",label:"차하점 사유 확인",detail:"기본점수 "+a.base+"점의 차하점. 별도 부여 근거 필요"};
  if(!Number.isInteger(value))return {kind:"exception",label:"인정점·환산 확인",detail:"소수점 점수로 별도 인정점 또는 환산 근거 필요"};
  return {kind:"invalid",label:"배점 불일치",detail:"평가기준의 평가항목 점수 조합으로 만들 수 없음"}
 }
 function review(parsed,reference,mappings={}){
  const aById=new Map(reference.areas.map(a=>[a.id,a]));
  const audit=[],totals=[],columnIssues=[],areaStats=[],summaryIssues=[];
  for(const d of parsed.columns){
   const id=mappings[d.excelCol]??d.areaId,area=aById.get(id);
   if(!area)columnIssues.push({classLabel:parsed.source.classLabel,file:parsed.source.file,sheet:parsed.source.sheet,col:d.excelCol,name:d.name,max:d.max,reason:d.reason||"평가계획 연결 누락"});
   else if(area.max!==d.max||normalized(area.area)!==normalized(d.name))columnIssues.push({classLabel:parsed.source.classLabel,file:parsed.source.file,sheet:parsed.source.sheet,col:d.excelCol,name:d.name,max:d.max,reason:"영역명 또는 만점이 일치하지 않음"});
  }
  for(const student of parsed.students){
   let validSum=0,allNumbers=true;
   for(let i=0;i<parsed.columns.length;i++){
    const d=parsed.columns[i],id=mappings[d.excelCol]??d.areaId,area=aById.get(id),v=student.values[i];
    if(v.score===null)allNumbers=false;
    else validSum+=v.score;
    const status=area&&area.max===d.max&&normalized(area.area)===normalized(d.name)
      ?allowedStatus(area,v.score):{kind:"unmapped",label:"기준 확인 필요",detail:"평가계획의 영역명·만점과 연결되지 않음"};
    audit.push({classLabel:student.classLabel,file:student.file,sheet:student.sheet,row:student.excelRow,number:student.studentNumber,col:d.excelCol,cell:d.excelCol+student.excelRow,subject:area?.subject||"",unit:area?.unit||"",name:d.name,max:d.max,base:area?.base??null,score:v.score,kind:status.kind,label:status.label,detail:status.detail,allowed:area?.allowed||[],page:area?.source_page??null,areaId:id||""})
   }
   const sum=Math.round(validSum*100)/100;
   const diff=student.recordedTotal===null?null:Math.round((student.recordedTotal-sum)*100)/100;
   totals.push({classLabel:student.classLabel,file:student.file,sheet:student.sheet,row:student.excelRow,number:student.studentNumber,recorded:student.recordedTotal,computed:allNumbers?sum:null,difference:allNumbers?diff:null,kind:!allNumbers?"missing":student.recordedTotal===null?"missing":Math.abs(diff)<.011?"ok":"invalid",label:!allNumbers?"점수 누락으로 계산 불가":student.recordedTotal===null?"합계 칸 없음":Math.abs(diff)<.011?"합계 정상":"합계 계산 오류"})
  }
  for(const d of parsed.columns){
   const records=audit.filter(x=>x.col===d.excelCol),nums=records.map(x=>x.score).filter(x=>Number.isFinite(x));
   const count=nums.length,sum=nums.reduce((a,b)=>a+b,0),average=count?Math.round(sum/count*10)/10:null;
   const stat={classLabel:parsed.source.classLabel,file:parsed.source.file,sheet:parsed.source.sheet,col:d.excelCol,subject:records[0]?.subject||"",name:d.name,count,sum,average,invalid:records.filter(x=>x.kind==="invalid").length,exception:records.filter(x=>x.kind==="exception").length,unmapped:records.filter(x=>x.kind==="unmapped").length};
   areaStats.push(stat);
   for(const [key,actual] of [["응시생수",count],["총점",sum],["평균",average]]){
    const src=parsed.summaries[key];if(!src)continue;
    const raw=src.values[d.col],recorded=key==="응시생수"?n(asText(raw).replace(/\s*명/g,"")):n(raw);
    if(recorded===null){summaryIssues.push({...stat,key,recorded:null,computed:actual,label:"집계 원본 확인 필요"});continue}
    const mismatch=key==="평균"?Math.abs(recorded-actual)>.101:Math.abs(recorded-actual)>.011;
    if(mismatch)summaryIssues.push({...stat,key,recorded,computed:actual,label:"집계 불일치"})
   }
  }
  return {audit,totals,columnIssues,areaStats,summaryIssues,exclusions:parsed.exclusions,source:parsed.source}
 }
 return {normalized,n,colName,parseMatrix,review,pickArea,allowedStatus}
})();
