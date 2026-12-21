"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import RavenLogo from "./RavenLogo";
import {useTheme} from "@/contexts/ThemeContext";
import { usePathname, useRouter } from "next/navigation";
import { API_BASE_URL } from "@/lib/api-config";

type AdminLayoutProps = { children: React.ReactNode };

function subscribeDesktop(notify: () => void) {
  const query = window.matchMedia("(min-width: 64rem)");
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}

export default function AdminLayout({ children }: AdminLayoutProps) {
  const {theme,toggleTheme}=useTheme();
  const desktop = useSyncExternalStore(subscribeDesktop, () => window.matchMedia("(min-width: 64rem)").matches, () => false);
  const [desktopOpen, setDesktopOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const sidebarOpen = desktop ? desktopOpen : mobileOpen;
  const setSidebarOpen = desktop ? setDesktopOpen : setMobileOpen;
  const [isAuthorized, setIsAuthorized] = useState(true);
  const [loading, setLoading] = useState(true);
  const pathname = usePathname();
  const router = useRouter();
  const menuItems = [
    { title: "Dashboard", icon: "📊", href: "/admin", description: "Overview & statistics" },
    { title: "Hero Settings", icon: "🎨", href: "/admin/hero-settings", description: "Customize hero section" },
    { title: "Community Links", icon: "🔗", href: "/admin/community-links", description: "Manage footer links" },
    { title: "Chain Management", icon: "⛓️", href: "/admin/chains", description: "Add, disable & remove chains" },
    { title: "Project Chain Audit", icon: "🧭", href: "/admin/project-chains", description: "Verify project chain mappings" },
    { title: "Project Approval", icon: "✅", href: "/admin/approvals", description: "Review readiness & approve projects" },
    { title: "Collab Readiness", icon: "📋", href: "/admin/collab-readiness", description: "Worker flags and blocked campaigns" },
    { title: "Collector Appeals", icon: "📝", href: "/admin/collector-appeals", description: "Recheck advisory evidence" },
    { title: "Collab Verification", icon: "🛡️", href: "/admin/collabs", description: "Provision verified founders (preview)" },
    { title: "Community Verification", icon: "🔎", href: "/admin/collab-communities", description: "Verify or revoke DAO representatives" },
    { title: "Google Integrations", icon: "📗", href: "/admin/google-integrations", description: "Creator Google Drive connections" },
    { title: "Audit Logs", icon: "📋", href: "/admin/audit-logs", description: "View system logs" },
    { title: "Alpha Moderation", icon: "⚡", href: "/admin/alpha", description: "Review alpha submissions" },
    { title: "Chat Moderation", icon: "💬", href: "/admin/chat", description: "Moderate chat messages" },
    { title: "User Management", icon: "👥", href: "/admin/users", description: "Manage users & bans" },
    { title: "Pending User Cleanup", icon: "🧹", href: "/admin/pending-users", description: "Remove unverified test accounts" },
    { title: "Raffle Management", icon: "🎟️", href: "/admin/raffles", description: "Cancel & review raffles" },
    { title: "Short Links", icon: "↗️", href: "/admin/short-links", description: "Create & track raffle links" },
  ];
  const isActive = (href: string) => href === "/admin" ? pathname === href : pathname?.startsWith(href);
  useEffect(() => {
    const verifyAccess = async () => {
      try {
        const headers = new Headers();
        const token = localStorage.getItem("raven_admin_token");
        if (token) headers.set("Authorization", `Bearer ${token}`);
        const response = await fetch(`${API_BASE_URL}/admin/overview`, { headers, credentials: "include", cache: "no-store" });
        if (!response.ok) { localStorage.removeItem("raven_admin_token"); setIsAuthorized(false); router.replace("/admin/login"); return; }
        setIsAuthorized(true);
      } catch { setIsAuthorized(false); router.replace("/admin/login"); }
      finally { setLoading(false); }
    };
    void verifyAccess();
  }, [router]);
  if (loading) return <div className="min-h-screen flex items-center justify-center bg-[#08090d] text-white"><div className="text-center"><div className="inline-block animate-spin"><div className="w-8 h-8 border-4 border-violet-500 border-t-transparent rounded-full"></div></div><p className="text-zinc-400 mt-4">Verifying admin access...</p></div></div>;
  if (!isAuthorized) return <div className="min-h-screen flex items-center justify-center bg-[#08090d] text-white"><div className="text-center"><div className="text-red-400 text-5xl mb-4">🔒</div><h1 className="text-2xl font-bold mb-2">Access Denied</h1><p className="text-zinc-400 mb-6">You do not have admin access</p><Link href="/admin/login" className="px-6 py-3 bg-violet-500 hover:bg-violet-600 rounded-lg font-bold transition-colors">Back to Login</Link></div></div>;
  const handleLogout = async () => { try { await fetch(`${API_BASE_URL}/auth/admin/logout`, { method: "POST", credentials: "include" }); } finally { localStorage.removeItem("raven_admin_token"); router.replace("/admin/login"); } };
  return <div className="admin-shell min-h-screen bg-[#08090d] text-white">
    <header className="fixed top-0 left-0 right-0 z-50 border-b border-white/10 bg-[#0a0b10]/95 backdrop-blur-xl"><div className="flex items-center justify-between px-6 py-4"><div className="flex items-center gap-4"><button type="button" aria-label="Toggle administration navigation" aria-expanded={sidebarOpen} aria-controls="admin-navigation" onClick={() => setSidebarOpen(!sidebarOpen)} className="w-10 h-10 flex items-center justify-center rounded-lg border border-white/10 hover:bg-white/5"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2"><path d={sidebarOpen ? "M3 3L17 17M3 17L17 3" : "M1 4H19M1 10H19M1 16H19"} /></svg></button><Link href="/admin" className="flex items-center gap-3"><RavenLogo compact/><span className="ui-admin-label">Administration</span></Link></div><div className="flex items-center gap-3"><button type="button" className="ui-theme-control" aria-label="Toggle color theme" onClick={toggleTheme}>{theme==="dark"?"Light":"Dark"}</button><Link href="/admin" className="px-4 py-2 text-xs font-bold rounded-lg border border-white/10 hover:bg-white/5">← Dashboard</Link><button onClick={handleLogout} className="px-4 py-2 text-xs font-bold border border-red-500/30 text-red-400 rounded-lg hover:bg-red-500/10 transition-colors">Logout</button></div></div></header>
    <aside id="admin-navigation" inert={!sidebarOpen} className={`fixed top-[73px] left-0 bottom-0 z-40 border-r border-white/10 bg-[#0a0b10]/95 backdrop-blur-xl transition-all duration-300 overflow-y-auto ${sidebarOpen ? "w-72" : "w-0"}`}><nav className="p-6 space-y-2">{menuItems.map((item) => <Link key={item.href} href={item.href} onClick={() => setMobileOpen(false)} aria-current={isActive(item.href)?"page":undefined} className={`block rounded-lg p-4 transition-all ${isActive(item.href) ? "bg-violet-500/20 border border-violet-500/50 shadow-lg shadow-violet-500/20" : "border border-white/10 hover:border-white/20 hover:bg-white/5"}`}><div className="flex items-center gap-3 mb-1"><span className="font-bold text-sm">{item.title}</span></div><p className="text-xs text-zinc-500">{item.description}</p></Link>)}</nav></aside>
    <main className={`pt-[73px] transition-all duration-300 ${sidebarOpen ? "lg:ml-72" : "ml-0"}`}><div className="min-h-[calc(100vh-73px)] bg-[#08090d] p-6 text-white">{children}</div></main>
    {sidebarOpen && <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={() => setSidebarOpen(false)} />}
  </div>;
}
