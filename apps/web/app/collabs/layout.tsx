"use client";
import type {ReactNode} from "react";
import Link from "next/link";
import {usePathname} from "next/navigation";
const tabs=[["/collabs","Overview"],["/collabs/marketplace","Marketplace"],["/collabs/intelligence","Community directory"],["/collabs/workspace","Workspace"],["/collabs/partner","Community inbox"],["/collabs/campaigns","Campaigns"],["/collabs/eligibility","Eligibility"],["/collabs/my-registrations","My registrations"]] as const;
export default function CollabsLayout({children}:{children:ReactNode}){
 const pathname=usePathname();
 return <><nav aria-label="Collaboration navigation" className="ro-subnav border-b"><div className="mx-auto flex max-w-[1440px] gap-2 overflow-x-auto px-4 py-3 sm:px-8">{tabs.map(([href,label])=>{const active=pathname===href||(href!=="/collabs"&&pathname.startsWith(href+"/"));return <Link key={href} href={href} aria-current={active?"page":undefined} className="ui-nav-item shrink-0 whitespace-nowrap px-3 py-2 text-sm font-medium">{label}</Link>;})}</div></nav>{children}</>;
}
