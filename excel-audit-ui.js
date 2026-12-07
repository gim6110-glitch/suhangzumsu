/* ScoreGuard Excel UI, browser-only and anonymous output. */
"use strict";
const sgX={parsed:[],results:[],errors:[],mapping:{},reference:null,busy:false};
const gx=id=>document.getElementById(id);
const gxHtml=x=>String(x??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
const gxFmt=x=>typeof x==="number"?x.toLocaleString("ko-KR"):"—";
function gxReference(){
 if(state.source==="pending-plan")return null;
 const r=state.referenceSources?.[state.planScope];
 if(["vocational","grade2","grade3"].includes(state.source)&&r)return {key:state.planScope,name:r.source_name||state.planScope,areas:r.areas};
 const custom=(state.areas||[]).filter(a=>a.allowed?.length);
 return custom.length?{key:"custom",name:"검토 후 승인한 평가계획",areas:custom}:null
}
function gxTitle(){
 const r=gxReference();
 gx("gx-plan").textContent=r?r.name+" · 수행평가 "+r.areas.length+"개 영역":"평가계획 PDF를 먼저 적용하거나 영역별 배점을 승인해 주세요.";
}
async function gxLibrary(){
 if(window.XLSX)return window.XLSX;
 if(window.__gxLoading)return window.__gxLoading;
 window.__gxLoading=new Promise((resolve,reject)=>{
  const s=document.createElement("script");s.src="https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js";s.async=true;
  s.onload=()=>window.XLSX?resolve(window.XLSX):reject(Error("엑셀 라이브러리 초기화 실패"));
  s.onerror=()=>reject(Error("엑셀 라이브러리 다운로드 실패 — 학교망에서 cdn.sheetjs.com 접속을 확인하세요."));
  document.head.appendChild(s)
 }).catch(e=>{window.__gxLoading=null;throw e});
 return window.__gxLoading
}
function gxInit(){
 const panel=document.createElement("section");panel.id="gx-panel";panel.className="details";
 panel.innerHTML=[
 '<div class="section-top"><div><div class="eyebrow">EXCEL SCORE AUDIT</div><h2>수행평가 엑셀 전수 검증</h2>',
 '<p class="section-desc">평가계획 PDF를 먼저 선택하고 2-1.xlsx, 2-2.xlsx 같은 학급별 일람표를 올려주세요. 이름과 학번은 결과에 저장하지 않습니다.</p></div></div>',
 '<div class="gx-upload"><label class="btn secondary" for="plan-input">① 평가계획 PDF 선택</label><label class="btn primary" for="gx-file">② 일람표 Excel 선택</label><input type="file" id="gx-file" accept=".xlsx" multiple hidden><span>엑셀 여러 파일 가능 · 파일당 최대 15MB</span></div>',
 '<div class="notice neutral"><div><b>현재 적용할 평가계획</b><p id="gx-plan"></p></div></div>',
 '<div id="gx-status" class="helper">엑셀을 넣으면 전체 점수와 학생별 합계·응시생수·총점·평균을 검사합니다.</div>',
 '<div id="gx-summary" class="summary-grid"></div>',
 '<div id="gx-results" hidden>',
 '<div class="section-top"><h3>배점 불일치 및 확인사항</h3><div class="actions"><button class="btn primary" id="gx-export">익명 검증 엑셀 저장</button><button class="btn secondary" id="gx-export-csv">이상점수 CSV</button></div></div>',
 '<div id="gx-warnings"></div><label class="check"><input type="checkbox" id="gx-problems" checked> 이상·확인 필요만 보기</label>',
 '<div class="table-wrap"><table><thead><tr><th>학급</th><th>위치</th><th>과목</th><th>평가 영역</th><th>점수</th><th>기본·만점</th><th>판정</th><th>확인 내용</th></tr></thead><tbody id="gx-audit"></tbody></table></div>',
 '<h3>합계 · 응시생수 · 평균 검산</h3><div id="gx-totals"></div><h3>미대응 평가영역 열</h3><div id="gx-mapping"></div>',
 '</div>'
 ].join("");
 gx("sheet-drop").insertAdjacentElement("beforebegin",panel);
 gx("gx-file").addEventListener("change",e=>{const files=[...e.target.files];if(files.length)gxLoad(files);e.target.value=""});
 gx("gx-problems").addEventListener("change",gxRenderAudit);
 gx("gx-export").addEventListener("click",gxExport);
 gx("gx-export-csv").addEventListener("click",gxExportCsv);
 document.querySelector("#plan-scope")?.addEventListener("change",()=>{gxClearResults();gxTitle()});
 document.querySelector("#plan-input")?.addEventListener("change",()=>setTimeout(gxTitle,700));
 gxTitle();
}
async function gxLoad(files){
 if(sgX.busy){toast("다른 엑셀을 분석 중입니다.");return}
 sgX.busy=true;sgX.parsed=[];sgX.errors=[];sgX.mapping={};sgX.results=[];
 try{
  const reference=gxReference();if(!reference)throw Error("적용할 평가계획이 없습니다. PDF를 먼저 업로드하고 배점 기준을 확인하세요.");
  if(files.length>12)throw Error("한 번에 12개 엑셀까지만 분석할 수 있습니다.");
  await gxLibrary();sgX.reference=reference;
  for(const f of files){
   if(!/\.xlsx$/i.test(f.name))throw Error("xlsx 파일만 지원합니다: "+f.name);
   if(f.size>15*1024*1024)throw Error("15MB 초과 파일: "+f.name);
   gx("gx-status").textContent=f.name+" 분석 중…";
   const wb=XLSX.read(await f.arrayBuffer(),{type:"array",dense:true,cellDates:false,cellFormula:false});
   for(const name of wb.SheetNames){
    const sh=wb.Sheets[name];if(!sh?.["!ref"])continue;
    try{
     const range=XLSX.utils.decode_range(sh["!ref"]);
     if(range.e.r>3000||range.e.c>199)throw Error("시트가 너무 큽니다 (3,000행·200열 제한)");
     const matrix=XLSX.utils.sheet_to_json(sh,{header:1,raw:true,defval:null,blankrows:true});
     const p=ScoreGuardExcelEngine.parseMatrix(matrix,reference,{file:f.name,sheet:name});
     const grade=reference.key==="grade2"?2:["grade3","vocational"].includes(reference.key)?3:null;
     if(grade&&p.source.grade&&grade!==p.source.grade)throw Error("엑셀 "+p.source.grade+"학년과 적용 평가계획 "+grade+"학년이 다릅니다.");
     sgX.parsed.push(p)
    }catch(e){sgX.errors.push({file:f.name,sheet:name,reason:e.message})}
   }
  }
  if(!sgX.parsed.length)throw Error("검증 가능한 시트가 없습니다. "+sgX.errors.map(x=>x.file+" / "+x.reason).join(" | "));
  gxRecompute();
  toast("엑셀 "+sgX.parsed.length+"개 시트를 검증했습니다.");
 }catch(e){gx("gx-status").textContent="분석 실패: "+e.message;toast(e.message);console.error(e)}
 finally{sgX.busy=false}
}
function gxRecompute(){
 sgX.results=sgX.parsed.map((p,i)=>ScoreGuardExcelEngine.review(p,sgX.reference,sgX.mapping[i]||{}));
 const all=sgX.results.flatMap(r=>r.audit),totals=sgX.results.flatMap(r=>r.totals),summaries=sgX.results.flatMap(r=>r.summaryIssues);
 const count=k=>all.filter(a=>a.kind===k).length;
 gx("gx-summary").innerHTML=[
 ["전체 영역 점수",all.length],["일반 배점 일치",count("ok")],["배점 불일치",count("invalid")],
 ["차하점·인정점 확인",count("exception")],["영역 미대응·누락",count("unmapped")+count("missing")],
 ["합계 계산 오류",totals.filter(x=>x.kind==="invalid").length],["응시생수·총점·평균 확인",summaries.length],
 ["학적변동 제외",sgX.results.flatMap(r=>r.exclusions).length]
 ].map(([title,value])=>'<div class="summary-item">'+title+'<b>'+gxFmt(value)+'</b></div>').join("");
 gx("gx-status").textContent=sgX.parsed.map(p=>p.source.classLabel).join(", ")+" · 전체 "+all.length+"점수 · 학생 합계 "+totals.length+"건 검산 · 미검증 시트 "+sgX.errors.length+"개.";
 const warnings=[];
 if(sgX.reference.key==="grade2")warnings.push("평가계획 57쪽의 ‘얼굴형에 따른 메이크업’은 기본점수 12점과 차하점 5점 표기가 서로 맞지 않습니다. 해당 영역의 일반 허용 총점은 12·16·20·24·28·32·36·40점입니다.");
 if(sgX.errors.length)warnings.push("미검증 시트: "+sgX.errors.map(e=>e.file+"/"+e.sheet+": "+e.reason).join(" | "));
 const unmatched=sgX.results.flatMap(r=>r.columnIssues);
 if(unmatched.length)warnings.push("평가계획에 연결되지 않은 점수 열 "+unmatched.length+"개는 정상 판정을 보류했습니다.");
 gx("gx-warnings").innerHTML=warnings.map(t=>'<div class="notice neutral"><div>'+gxHtml(t)+'</div></div>').join("");
 gx("gx-results").hidden=false;gxRenderAudit();gxRenderTotals();gxRenderMapping()
}
function gxRenderAudit(){
 const all=sgX.results.flatMap(r=>r.audit);
 const list=gx("gx-problems").checked?all.filter(x=>x.kind!=="ok"):all;
 const css={ok:"ok",invalid:"error",exception:"review",unmapped:"review",missing:"review"};
 gx("gx-audit").innerHTML=list.slice(0,1500).map(r=>
  '<tr><td>'+gxHtml(r.classLabel)+'</td><td>'+gxHtml(r.cell)+'<div class="muted">순번 '+r.number+'</div></td><td>'+gxHtml(r.subject||"미대응")+'</td><td>'+gxHtml(r.name)+'</td><td><b>'+gxFmt(r.score)+'</b></td><td>'+gxFmt(r.base)+' / '+gxFmt(r.max)+'</td><td><span class="status '+css[r.kind]+'">'+gxHtml(r.label)+'</span></td><td>'+gxHtml(r.detail)+'<div class="muted">계획 '+(r.page||"—")+'쪽</div></td></tr>'
 ).join("")||'<tr><td colspan="8" class="empty">현재 조건에서 확인할 이상 점수는 없습니다.</td></tr>';
}
function gxRenderTotals(){
 const t=sgX.results.flatMap(r=>r.totals),ss=sgX.results.flatMap(r=>r.summaryIssues);
 const lines=t.filter(x=>x.kind!=="ok").map(x=>'<tr><td>'+gxHtml(x.classLabel)+'</td><td>'+x.row+'행·'+x.number+'번</td><td>학생 합계</td><td>'+gxFmt(x.recorded)+'</td><td>'+gxFmt(x.computed)+'</td><td>'+gxHtml(x.label)+'</td></tr>');
 lines.push(...ss.map(x=>'<tr><td>'+gxHtml(x.classLabel)+'</td><td>'+x.col+'열</td><td>'+gxHtml(x.key)+'</td><td>'+gxFmt(x.recorded)+'</td><td>'+gxFmt(x.computed)+'</td><td>'+gxHtml(x.label)+'</td></tr>'));
 gx("gx-totals").innerHTML='<p class="helper">학생 합계 '+t.length+'건 중 오류 '+t.filter(x=>x.kind==="invalid").length+'건, 집계 확인 '+ss.length+'건</p><div class="table-wrap"><table><thead><tr><th>학급</th><th>위치</th><th>항목</th><th>기록</th><th>재계산</th><th>판정</th></tr></thead><tbody>'+ (lines.join("")||'<tr><td colspan="6" class="empty">합계·집계 오류 없음</td></tr>')+'</tbody></table></div>'
}
function gxRenderMapping(){
 const nodes=[];
 sgX.parsed.forEach((p,i)=>{
  const cols=p.columns.filter(c=>!c.matched||sgX.mapping[i]?.[c.excelCol]);
  if(!cols.length)return;
  nodes.push('<p><b>'+gxHtml(p.source.classLabel)+' · '+gxHtml(p.source.file)+'</b></p>');
  for(const d of cols){
   const options=sgX.reference.areas.filter(a=>a.max===d.max).map(a=>'<option value="'+gxHtml(a.id)+'" '+(sgX.mapping[i]?.[d.excelCol]===a.id?"selected":"")+'>'+gxHtml(a.subject+" / "+a.area)+"</option>").join("");
   nodes.push('<label class="gx-map">'+gxHtml(d.excelCol+"열 · "+d.name)+" ("+d.max+"점) — "+gxHtml(d.reason)+'<select data-gx-sheet="'+i+'" data-gx-col="'+gxHtml(d.excelCol)+'"><option value="">검증 보류</option>'+options+'</select></label>');
  }
 });
 gx("gx-mapping").innerHTML=nodes.join("")||'<p class="muted">모든 점수 열의 영역명과 만점이 일치합니다.</p>';
 gx("gx-mapping").querySelectorAll("[data-gx-sheet]").forEach(el=>el.addEventListener("change",e=>{
  const i=Number(e.target.dataset.gxSheet),c=e.target.dataset.gxCol;
  sgX.mapping[i]??={};sgX.mapping[i][c]=e.target.value;gxRecompute()
 }));
}
function gxSheet(X,rows,widths){
 const sheet=X.utils.aoa_to_sheet(rows);
 sheet["!cols"]=widths.map(w=>({wch:w}));
 return sheet
}
function gxExport(){
 if(!sgX.results.length){toast("검증 결과가 없습니다.");return}
 try{
  const X=XLSX,w=X.utils.book_new(),all=sgX.results.flatMap(r=>r.audit),totals=sgX.results.flatMap(r=>r.totals),stats=sgX.results.flatMap(r=>r.areaStats),issues=all.filter(x=>x.kind!=="ok");
  const headers=["학급","파일","시트","학생순번","엑셀행","셀주소","과목","능력단위","평가영역","기록점수","기본점수","만점","판정","사유","평가계획쪽","가능점수"];
  const serialize=r=>[r.classLabel,r.file,r.sheet,r.number,r.row,r.cell,r.subject,r.unit,r.name,r.score,r.base,r.max,r.label,r.detail,r.page,r.allowed.join(", ")];
  const add=(name,rows,widths)=>X.utils.book_append_sheet(w,gxSheet(X,rows,widths),name);
  add("종합 요약",[["검증 항목","결과"],["평가계획",sgX.reference.name],["검증 시트",sgX.parsed.length],["전체 영역 점수",all.length],["일반 배점 일치",all.filter(x=>x.kind==="ok").length],["배점 불일치",issues.filter(x=>x.kind==="invalid").length],["예외사유 확인",issues.filter(x=>x.kind==="exception").length],["영역 미대응",issues.filter(x=>x.kind==="unmapped").length],["학생별 합계 오류",totals.filter(x=>x.kind==="invalid").length],["미검증 시트",sgX.errors.length],["주의","정상은 가능한 배점에 포함된다는 뜻이며 실제 채점의 정확성은 별도 확인해야 합니다."],["개인정보","학생 이름·학번 제외"]],[28,72]);
  add("이상점수",[headers,...issues.map(serialize)],[12,24,15,12,10,10,22,22,32,12,12,10,22,55,14,65]);
  add("전체점수",[headers,...all.map(serialize)],[12,24,15,12,10,10,22,22,32,12,12,10,22,55,14,65]);
  add("학생별 합계",[["학급","파일","시트","순번","엑셀 행","기록합계","재계산합계","차이","판정"],...totals.map(r=>[r.classLabel,r.file,r.sheet,r.number,r.row,r.recorded,r.computed,r.difference,r.label])],[12,25,14,10,12,15,15,12,22]);
  add("영역별 집계",[["학급","파일","열","과목","평가영역","응시생수","총점","평균","배점불일치","예외확인","미대응"],...stats.map(r=>[r.classLabel,r.file,r.col,r.subject,r.name,r.count,r.sum,r.average,r.invalid,r.exception,r.unmapped])],[12,25,10,20,32,14,13,12,16,14,14]);
  add("미대응 기준",[["학급","파일","시트","열","영역","만점","사유"],...sgX.results.flatMap(r=>r.columnIssues).map(r=>[r.classLabel,r.file,r.sheet,r.col,r.name,r.max,r.reason])],[12,25,13,10,32,12,65]);
  add("집계 확인",[["학급","파일","시트","열","영역","검증 항목","기록값","재계산값","판정"],...sgX.results.flatMap(r=>r.summaryIssues).map(r=>[r.classLabel,r.file,r.sheet,r.col,r.name,r.key,r.recorded,r.computed,r.label])],[12,25,13,10,32,15,14,14,20]);
  add("검사제외",[["학급","파일","시트","엑셀행","순번","사유"],...sgX.results.flatMap(r=>r.exclusions).map(r=>[r.classLabel,r.file,r.sheet,r.excelRow,r.studentNumber,r.reason]),...sgX.errors.map(r=>["",r.file,r.sheet,"","",r.reason])],[12,25,14,12,12,65]);
  X.writeFile(w,"수행평가_전수검증_익명보고서.xlsx",{compression:true});
  toast("익명 엑셀 보고서를 저장했습니다.")
 }catch(e){toast("결과 저장 실패: "+e.message)}
}
function gxExportCsv(){
 const list=sgX.results.flatMap(r=>r.audit).filter(r=>r.kind!=="ok");
 downloadCSV("수행평가_이상점수_익명.csv",["학급","파일","시트","순번","셀","과목","영역","점수","만점","판정","사유"],list.map(r=>[r.classLabel,r.file,r.sheet,r.number,r.cell,r.subject,r.name,r.score,r.max,r.label,r.detail]));
}
function gxClearResults(){
 if(!sgX.results.length)return;
 sgX.parsed=[];sgX.results=[];sgX.errors=[];sgX.mapping={};sgX.reference=null;
 if(gx("gx-results"))gx("gx-results").hidden=true;
 if(gx("gx-summary"))gx("gx-summary").innerHTML="";
 if(gx("gx-status"))gx("gx-status").textContent="평가계획이 변경되었습니다. 일람표 Excel을 다시 올려 검증하세요.";
}
const gxOriginalImportPlan=importPlan;
importPlan=async function(file){gxClearResults();try{return await gxOriginalImportPlan(file)}finally{if(gx("gx-plan"))gxTitle()}};
document.addEventListener("DOMContentLoaded",gxInit);
