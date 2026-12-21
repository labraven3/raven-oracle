import { createHash, randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";

type AuthPortal = "user" | "admin";

/** Creates a signed JWT with an explicit portal scope. */
export async function createAuthToken(userId: string, portal: AuthPortal = "user") {
  return jwt.sign({ sub: userId, portal }, env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: "7d", jwtid: randomUUID(),
  });
}

export async function verifyAuthToken(
  token: string,
  expectedPortal: AuthPortal | "any" = "any"
) {
  try {
    const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });

    if (
      typeof payload !== "object" ||
      typeof payload.sub !== "string" ||
      (payload.portal !== "user" && payload.portal !== "admin") ||
      (expectedPortal !== "any" && payload.portal !== expectedPortal)
    ) {
      throw new Error("Invalid authentication token");
    }

    if (!payload.exp || await prisma.sessionRevocation.findUnique({ where: { digest: sessionDigest(token) } })) return null;
    const user = await prisma.user.findFirst({ where: { id: payload.sub, status: "ACTIVE", deletedAt: null } });
    if (payload.portal === "admin" && (!user?.adminApprovedAt || !["ADMIN", "MODERATOR"].includes(user.role))) return null;
    return user;
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) throw new Error("Authentication token expired");
    if (error instanceof jwt.NotBeforeError) throw new Error("Authentication token not yet valid");
    if (error instanceof jwt.JsonWebTokenError) throw new Error("Invalid authentication token");
    throw error;
  }
}

// Never persist the bearer credential. Key by the signed header + payload.
function sessionDigest(token: string) {
  return createHash("sha256").update(token.slice(0, token.lastIndexOf("."))).digest("hex");
}

export async function revokeSession(token: string | null, portal: AuthPortal) {
  if (!token) return;
  let payload;
  try { payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] }); }
  catch { return; } // Invalid/expired sessions cannot be used.
  if (typeof payload !== "object" || payload.portal !== portal || !payload.exp) return;
  const digest = sessionDigest(token);
  await prisma.sessionRevocation.upsert({ where: { digest }, update: {},
    create: { digest, expiresAt: new Date(payload.exp * 1000) } });
  await prisma.sessionRevocation.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  return payload.sub;
}
