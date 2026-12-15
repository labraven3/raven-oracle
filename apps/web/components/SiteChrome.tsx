"use client";
import type {ReactNode} from "react";
import {usePathname} from "next/navigation";
import SiteHeader from "./SiteHeader";
import SiteFooter from "./SiteFooter";
import CreatorQuickActions from "./CreatorQuickActions";
export default function SiteChrome({children}:{children:ReactNode}){
 const pathname=usePathname();
 if(pathname==="/admin"||pathname.startsWith("/admin/")||pathname==="/api"||pathname.startsWith("/api/"))return <>{children}</>;
 return <div className="ui-site flex min-h-screen flex-col"><SiteHeader/><CreatorQuickActions/><div className="flex-1">{children}</div><SiteFooter/></div>;
}
