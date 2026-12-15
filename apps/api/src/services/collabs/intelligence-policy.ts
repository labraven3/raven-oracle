export type CommunityHistory={proposed:number;reserved:number;settled:number;cancelled:number};
export type DiscoveryCandidate={id:string;name:string;officialUrl:string;verifiedAt:Date;history:CommunityHistory};
export function budgetFit(available:{gtd:number;fcfs:number},requested:{gtd:number;fcfs:number}){
 if(![available.gtd,available.fcfs,requested.gtd,requested.fcfs].every(n=>Number.isSafeInteger(n)&&n>=0)||requested.gtd+requested.fcfs===0)throw Error("INVALID_DISCOVERY_BUDGET");
 const limits=[requested.gtd?Math.floor(available.gtd/requested.gtd):Infinity,requested.fcfs?Math.floor(available.fcfs/requested.fcfs):Infinity];
 const maxCampaigns=Math.min(...limits);
 return {fits:maxCampaigns>=1,maxCampaigns};
}
export function rankCommunities(rows:readonly DiscoveryCandidate[],mode:"new"|"returning"|"all"){
 return rows.filter(r=>!r.history.proposed&&!r.history.reserved&&(mode==="all"||(mode==="new"?r.history.settled===0:r.history.settled>0)))
  .sort((a,b)=>(mode==="new"?0:b.history.settled-a.history.settled)||a.name.localeCompare(b.name,"en")||(a.id<b.id?-1:a.id>b.id?1:0))
  .map(r=>({...r,reason:r.history.settled>0?"Previously settled with this project":"No settled collaboration with this project"}));
}
export function draftTemplate(projectName:string,communityName:string,gtd:number,fcfs:number){
 return "Hi "+communityName+" team,\n\n"+projectName+" would like to discuss a protected Raven Oracle collaboration for "+gtd+" GTD and "+fcfs+" FCFS spots. Would you be interested in reviewing the exact terms through Raven Collabs? Eligibility and allocation would be handled through the protected workflow, subject to independent acceptance and founder approval.\n\nNo mint rights are granted by this message. Thank you!";
}
