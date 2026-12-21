"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { groups } from "./tools";
import styles from "@/components/navigation.module.css";

export default function CollabsLayout({ children }: { children: ReactNode }) {
  const path = usePathname();
  // The overview has its own role picker. Inside a tool, only show related destinations.
  if (path === "/collabs") return children;
  const group = groups.find(item => item.tools.some(tool => tool.href === path))
    ?? groups.find(item => item.tools.some(tool => path.startsWith(tool.href + "/")))
    ?? groups[0];
  return (
    <>
      <nav aria-label="Collaboration navigation" className="ro-subnav border-b">
        <div className={styles.related}>
          <Link href={group.href}>← All collabs</Link>
          {group.tools.map(tool => tool.href !== path && (
            <Link key={tool.href} href={tool.href}>{tool.short}</Link>
          ))}
        </div>
      </nav>
      {children}
    </>
  );
}
