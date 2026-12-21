import type { Request } from "express";
import type { AuthAuditEvent } from "@prisma/client";
import { prisma } from "../lib/prisma.js";

interface AuthAuditParams {
  userId?: string | undefined;
  event: AuthAuditEvent;
  success: boolean;
  provider?: string | undefined;
  reason?: string | undefined;
  metadata?: Record<string, unknown> | undefined;
  req?: Request | undefined;
}

// Fixed event codes only. Never log request headers, OAuth state, emails or provider responses.
export async function logAuthEvent(params: AuthAuditParams): Promise<void> {
  try {
    await prisma.authAuditLog.create({ data: {
      userId: params.userId ?? null, event: params.event, provider: params.provider ?? null,
      success: params.success, reason: params.success ? null :
        (params.reason && /^[a-z_]{1,48}$/.test(params.reason) ? params.reason : "authentication_failed"),
    } });
  } catch { console.warn("Authentication audit unavailable", params.event); }
}

export function logLoginSuccess(userId: string, req: Request): Promise<void> {
  return logAuthEvent({ userId, event: "LOGIN_SUCCESS", success: true, provider: "EMAIL", req });
}

export function logLoginFailed(email: string | undefined, reason: string, req: Request): Promise<void> {
  return logAuthEvent({ event: "LOGIN_FAILED", success: false, provider: "EMAIL", reason, metadata: email ? { email } : undefined, req });
}

export function logRegistration(userId: string, req: Request): Promise<void> {
  return logAuthEvent({ userId, event: "REGISTER_SUCCESS", success: true, provider: "EMAIL", req });
}

export function logEmailVerificationSuccess(userId: string, req: Request): Promise<void> {
  return logAuthEvent({ userId, event: "EMAIL_VERIFICATION_SUCCESS", success: true, req });
}

export function logEmailVerificationFailed(reason: string, req: Request): Promise<void> {
  return logAuthEvent({ event: "EMAIL_VERIFICATION_FAILED", success: false, reason, req });
}

export function logOtpRequest(userId: string, req: Request): Promise<void> {
  return logAuthEvent({ userId, event: "OTP_REQUEST", success: true, req });
}

export function logOtpVerificationSuccess(userId: string, req: Request): Promise<void> {
  return logAuthEvent({ userId, event: "OTP_VERIFICATION_SUCCESS", success: true, req });
}

export function logOtpVerificationFailed(userId: string | undefined, reason: string, req: Request): Promise<void> {
  return logAuthEvent({ userId, event: "OTP_VERIFICATION_FAILED", success: false, reason, req });
}

export function logLogout(userId: string, req: Request): Promise<void> {
  return logAuthEvent({ userId, event: "LOGOUT", success: true, req });
}

export function logOAuthLoginSuccess(userId: string, provider: string, req: Request): Promise<void> {
  return logAuthEvent({ userId, event: "OAUTH_LOGIN_SUCCESS", success: true, provider, req });
}

export function logOAuthLoginFailed(provider: string, reason: string, req: Request): Promise<void> {
  return logAuthEvent({ event: "OAUTH_LOGIN_FAILED", success: false, provider, reason, req });
}
