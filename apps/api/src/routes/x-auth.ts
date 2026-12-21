import { bindBrowser, browserBinding, clearBinding } from "../services/discord-join-oauth.js";
import { Router, type Request, type Response } from "express";
import { verifyAuthToken } from "../services/auth.service.js";
import { xJoinRetry, connectXAccount, createXAuthorizationUrl } from "../services/x-oauth.service.js";
import { env } from "../config/env.js";
import { logOAuthLoginSuccess, logOAuthLoginFailed } from "../services/auth-audit.service.js";

const router = Router();
function requestToken(req: Request) { const header = req.headers.authorization; if (header?.startsWith("Bearer ")) return header.slice(7).trim(); const cookie = req.headers.cookie?.split(";").map((part) => part.trim()).find((part) => part.startsWith("raven_token=")); return cookie ? decodeURIComponent(cookie.slice("raven_token=".length)) : null; }
function safeReturnTo(value: unknown) { if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null; return value; }

router.get("/start", async (req, res, next) => {
  try {
    res.setHeader("Cache-Control", "private, no-store");
    if (env.RAVEN_STAGING_MODE === "true" && env.X_GIVEAWAY_NONMETERED_READS !== "true")
      return res.status(503).json({ message: "X profile reads are disabled on staging. Use Discord or email." });
    const isLogin = req.query.login === "1" || req.query.login === "true";
    const token = isLogin ? null : requestToken(req);
    const session = token ? await verifyAuthToken(token, "user") : null;
    if (token && !session) return res.sendStatus(401);
    const authorizationUrl = createXAuthorizationUrl(session?.id ?? null, safeReturnTo(req.query.returnTo));
    bindBrowser(res, authorizationUrl);
    return res.json({ success: true, authorizationUrl });
  } catch (error) { next(error); }
});
router.get("/callback", async (req, res) => {
  const state = typeof req.query.state === "string" ? req.query.state : "";
  const retry = xJoinRetry(state);
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  try {
    if (req.query.error || typeof req.query.code !== "string" || !state) throw Error("Authorization cancelled.");
    const result = await connectXAccount(req.query.code, state, await browserBinding(req));
    clearBinding(res);
    res.cookie("raven_token", result.authToken, { path: "/", httpOnly: true, sameSite: "lax",
      secure: env.WEB_ORIGIN.startsWith("https://"), maxAge: 604800000 });
    logOAuthLoginSuccess(result.user.id, "X", req).catch(() => {});
    if (result.returnTo) return res.redirect(env.WEB_ORIGIN + result.returnTo);
    if (result.login) return res.redirect(env.WEB_ORIGIN + "/dashboard");
    return res.redirect(env.WEB_ORIGIN + "/account#social=x&status=connected&account=" + encodeURIComponent(result.account.providerUsername ?? result.account.providerAccountId));
  } catch {
    logOAuthLoginFailed("X", "Authorization failed", req).catch(() => {});
    if (retry) return res.redirect(env.WEB_ORIGIN + retry);
    return res.redirect(env.WEB_ORIGIN + "/login?oauth=x&status=error&message=Authorization%20failed.%20Please%20retry.");
  }
});
export default router;
