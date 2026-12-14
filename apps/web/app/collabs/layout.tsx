"use client";
import type {ReactNode} from "react";
import Link from "next/link";
import {usePathname} from "next/navigation";
import {useTheme} from "@/contexts/ThemeContext";
const tabs=[["/collabs","Overview"],["/collabs/marketplace","Marketplace"],["/collabs/intelligence","Intelligence"],["/collabs/workspace","Workspace"],["/collabs/partner","Community inbox"],["/collabs/campaigns","Campaigns"],["/collabs/my-registrations","My registrations"]] as const;
export default function CollabsLayout({children}:{children:ReactNode}){
 const pathname=usePathname(),{theme}=useTheme(),light=theme==="light";
 return <><nav aria-label="Collaboration navigation" className={`ro-subnav border-b ${light?"border-slate-200 bg-white text-slate-700":"border-white/10 bg-[#09090d] text-zinc-300"}`}><div className="mx-auto flex max-w-[1440px] gap-2 overflow-x-auto px-4 py-3 sm:px-8">{tabs.map(([href,label])=>{const active=pathname===href||(href!=="/collabs"&&pathname.startsWith(href+"/"));return <Link key={href} href={href} aria-current={active?"page":undefined} className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-violet-500 ${active?"bg-violet-600 text-white":light?"hover:bg-slate-100":"hover:bg-white/5"}`}>{label}</Link>;})}</div></nav>{children}</>;
}
