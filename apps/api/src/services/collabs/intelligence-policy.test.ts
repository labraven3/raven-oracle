import assert from "node:assert/strict";
import {test} from "node:test";
import {budgetFit,rankCommunities,draftTemplate} from "./intelligence-policy.js";
test("budget calculation handles one tier and never overstates campaigns",()=>{
 assert.deepEqual(budgetFit({gtd:50,fcfs:100},{gtd:20,fcfs:30}),{fits:true,maxCampaigns:2});
 assert.deepEqual(budgetFit({gtd:0,fcfs:30},{gtd:0,fcfs:10}),{fits:true,maxCampaigns:3});
 assert.deepEqual(budgetFit({gtd:0,fcfs:30},{gtd:1,fcfs:10}),{fits:false,maxCampaigns:0});
 assert.throws(()=>budgetFit({gtd:1,fcfs:1},{gtd:0,fcfs:0}));
});
test("rank uses own settled history, excludes unresolved and avoids quality scores",()=>{
 const row=(id:string,settled:number,proposed=0,reserved=0)=>({id,name:id,officialUrl:"https://example.org",verifiedAt:new Date(0),history:{settled,proposed,reserved,cancelled:0}});
 const rows=[row("a",0),row("b",2),row("c",3,1),row("d",0,0,1)];
 assert.deepEqual(rankCommunities(rows,"all").map(r=>r.id),["b","a"]);
 assert.deepEqual(rankCommunities(rows,"new").map(r=>r.id),["a"]);
 assert.deepEqual(rankCommunities(rows,"returning").map(r=>r.id),["b"]);
 assert.match(draftTemplate("P","C",20,30),/20 GTD and 30 FCFS/);
});
