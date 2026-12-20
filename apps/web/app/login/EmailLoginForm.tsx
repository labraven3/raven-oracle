"use client";
import { useState } from "react";
import Link from "next/link";
import { API_BASE_URL } from "@/lib/api-config";
import { setToken } from "@/lib/auth";
export default function EmailLoginForm({ next }: { next: string }) {
const [email, setEmail] = useState("");
const [password, setPassword] = useState("");
const [error, setError] = useState("");
const [loading, setLoading] = useState(false);
async function submit(e: React.FormEvent) {
e.preventDefault(); setError(""); setLoading(true);
try {
const r = await fetch(`${API_BASE_URL}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ email, password }) });
const data = await r.json().catch(() => ({}));
if (!r.ok || !data.token) throw new Error(data.message || "Email login failed.");
setToken(data.token);
window.location.assign(next.startsWith("/") && !next.startsWith("/admin") ? next : "/dashboard");
} catch (err) { setError(err instanceof Error ? err.message : "Email login failed."); }
finally { setLoading(false); }
}
return (
<form onSubmit={submit} className="mt-6 space-y-4 text-left">
<label className="block text-sm font-medium">Email<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
<label className="block text-sm font-medium">Password<input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
{error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
<button type="submit" disabled={loading} style={{ color: '#000' }} className="w-full rounded-lg bg-amber-400 font-semibold px-4 py-2 text-black disabled:opacity-50">{loading ? "Signing in" : "Sign in with email"}</button>
<p className="text-center text-sm">New here? <Link href="/register" className="underline">Create an account</Link>  <Link href="/verify-email" className="underline">Resend verification</Link></p>
</form>
);
}
