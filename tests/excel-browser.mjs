import assert from "node:assert/strict";
import fs from "node:fs";
import {chromium} from "playwright";
import {spawn} from "node:child_process";
const server=spawn("python3",["-m","http.server","4181","--bind","127.0.0.1"],{stdio:"ignore"});
let browser;
try{
 await new Promise(r=>setTimeout(r,1100));
 browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
 const page=await browser.newPage({acceptDownloads:true});
 const failures=[];page.on("pageerror",e=>failures.push(e.message));
 await page.goto("http://127.0.0.1:4181/",{waitUntil:"domcontentloaded"});
 await page.waitForFunction(()=>document.querySelector("#stat-areas")?.textContent.trim()==="145",{timeout:35000});
 await page.selectOption("#plan-scope","grade2");
 await page.waitForFunction(()=>document.querySelector("#stat-areas")?.textContent.trim()==="30");
 await page.click('[data-tab="verify"]');
 await page.addScriptTag({url:"https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js"});
 const base64=await page.evaluate(()=>{
  const rows=Array.from({length:16},()=>[]);
  rows[4][1]="2026학년도 2학기 2학년 토탈미용과 1반";
  rows[6][1]="번호";rows[6][3]="성명";rows[6][4]="독서와 작문(3)";rows[6][5]="영어Ⅱ(3)";
  rows[6][6]="스포츠 과학(1)";rows[6][11]="미용의 기초(2)";rows[6][29]="합 계";
  const columns=[4,5,6,7,11],names=["독서 일지 작성하기","봉사활동 지원서 쓰기","건강체력","배드민턴","얼굴형에 따른 메이크업"],max=[30,30,60,40,40];
  columns.forEach((c,i)=>{rows[8][c]=names[i];rows[9][c]="만점:"+max[i]+".00"});
  rows[10][1]=1;rows[10][3]="EXAMPLE-NAME";[26,30,18,34,24].forEach((x,i)=>rows[10][columns[i]]=x);rows[10][29]=132;
  rows[11][1]=9;rows[11][3]="EXAMPLE-NAME-2";[16,10,17,11,6].forEach((x,i)=>rows[11][columns[i]]=x);rows[11][29]=60;
  rows[12][1]="응시생수";rows[13][1]="총 점";rows[14][1]="평 균";
  [2,2,2,2,2].forEach((x,i)=>rows[12][columns[i]]=x+" 명");
  [42,40,35,45,30].forEach((x,i)=>rows[13][columns[i]]=x);
  [21,20,17.5,22.5,15].forEach((x,i)=>rows[14][columns[i]]=x);
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),"sheet1");
  return XLSX.write(wb,{bookType:"xlsx",type:"base64"})
 });
 await page.locator("#gx-file").setInputFiles({name:"anonymized-test.xlsx",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",buffer:Buffer.from(base64,"base64")});
 await page.waitForFunction(()=>!sgX.busy&&sgX.results.length===1,{timeout:40000});
 const result=await page.evaluate(()=>({
  invalid:sgX.results[0].audit.filter(x=>x.kind==="invalid").map(x=>x.cell),
  exception:sgX.results[0].audit.filter(x=>x.kind==="exception").map(x=>x.cell),
  totalErrors:sgX.results[0].totals.filter(x=>x.kind!=="ok").length,
  aggregateErrors:sgX.results[0].summaryIssues.length,
  count:sgX.results[0].audit.length,
  namesRetained:JSON.stringify(sgX.parsed).includes("EXAMPLE-NAME")
 }));
 assert.equal(result.count,10);assert.deepEqual(result.invalid,["L12"]);
 assert.deepEqual(result.exception,["G12","H12"]);
 assert.equal(result.totalErrors,0);assert.equal(result.aggregateErrors,0);
 assert.equal(result.namesRetained,false);
 const [download]=await Promise.all([page.waitForEvent("download"),page.locator("#gx-export").click()]);
 const path=await download.path();
 const fileData=fs.readFileSync(path).toString("base64");
 const exported=await page.evaluate(b64=>{
  const wb=XLSX.read(b64,{type:"base64"});return {sheetNames:wb.SheetNames,namesFound:wb.SheetNames.some(n=>JSON.stringify(XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1})).includes("EXAMPLE-NAME"))}
 },fileData);
 assert(exported.sheetNames.includes("이상점수"));
 assert.equal(exported.namesFound,false,"Exported report must not contain student names");
 assert.equal(failures.length,0,"Page errors: "+JSON.stringify(failures));
 console.log("PASS: XLSX upload, 10 scores, anomalous L12, exception G12 H12, sums, aggregate checks and anonymized XLSX download");
}finally{if(browser)await browser.close();server.kill("SIGTERM")}
