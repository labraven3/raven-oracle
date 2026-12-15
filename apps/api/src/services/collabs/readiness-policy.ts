export type ReadinessConfig={planning:boolean;snapshot:boolean;recovery:boolean;evidence:boolean;settlement:boolean;automation:boolean;mintObservation:boolean;aiDraft:boolean;discordConfigured:boolean;witnessConfigured:boolean;rpcConfigured:boolean;aiConfigured:boolean};
export function readinessWarnings(c:ReadinessConfig){
 const warnings:string[]=[];
 if((c.snapshot||c.recovery||c.evidence||c.settlement||c.automation||c.mintObservation||c.aiDraft)&&!c.planning)warnings.push("Planning is disabled while dependent features are enabled.");
 if(c.planning&&!c.discordConfigured)warnings.push("Discord bot configuration is missing; real registration cannot be verified.");
 if((c.recovery||c.evidence||c.settlement||c.automation)&&!c.snapshot)warnings.push("Snapshot worker is disabled.");
 if((c.evidence||c.settlement||c.automation)&&!c.witnessConfigured)warnings.push("Independent witness URL or public key is missing or invalid.");
 if((c.settlement||c.automation)&&!c.evidence)warnings.push("Draw evidence worker is disabled.");
 if(c.automation&&!c.settlement)warnings.push("Automatic approvals require settlement.");
 if(c.mintObservation&&!c.rpcConfigured)warnings.push("Mint observation requires a configured HTTPS RPC and chain.");
 if(c.aiDraft&&!c.aiConfigured)warnings.push("AI draft provider configuration is missing.");
 return warnings;
}
export function httpsConfigured(value:string|undefined){
 try{const u=new URL(value??"");return u.protocol==="https:"&&!u.username&&!u.password;}catch{return false;}
}
