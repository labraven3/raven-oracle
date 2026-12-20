"use client";
import { useState } from "react";
import Link from "next/link";
import { API_BASE_URL } from "@/lib/api-config";
export default function RegisterPage() {
const [form, setForm] = useState({ username: "", displayName: "", email: "", password: "" });
const [message, setMessage] = useState("");
const [error, setError] = useState("");
const [loading, setLoading] = useState(false);
const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });
async function submit(e: React.FormEvent) {
e.preventDefault(); setError(""); setMessage(""); setLoading(true);
try {
const r = await fetch(`${API_BASE_URL}/auth/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
const data = await r.json().catch(() => ({}));
if (!r.ok) throw new Error(data.message || "Registration failed.");
setMessage(data.message || "Account created. Please verify your email, then sign in.");
} catch (err) { setError(err instanceof Error ? err.message : "Registration failed."); }
finally { setLoading(false); }
}
return (<main className="mx-auto max-w-md px-4 py-16">
<h1 className="text-3xl font-semibold">Create your account</h1>
<form onSubmit={submit} className="mt-6 space-y-4">
<label className="block text-sm font-medium">Username<input required pattern="[A-Za-z0-9_]{3,30}" value={form.username} onChange={set("username")} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
<label className="block text-sm font-medium">Display name<input value={form.displayName} onChange={set("displayName")} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
<label className="block text-sm font-medium">Email<input type="email" required autoComplete="email" value={form.email} onChange={set("email")} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
<label className="block text-sm font-medium">Password<input type="password" required minLength={12} autoComplete="new-password" value={form.password} onChange={set("password")} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
<p className="text-xs opacity-70">At least 12 characters with upper-case, lower-case and a number.</p>
{error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
{message ? <p role="status" className="text-sm text-green-700">{message}</p> : null}
<button type="submit" disabled={loading} style={{ color: '#000' }} className="w-full rounded-lg bg-amber-400 font-semibold px-4 py-2 text-black disabled:opacity-50">{loading ? "Creating account" : "Create account"}</button>
</form>
<p className="mt-4 text-sm">Already registered? <Link href="/login" className="underline">Sign in</Link>  <Link href="/verify-email" className="underline">Resend verification</Link></p>
</main>);
}
