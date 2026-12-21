import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

type Artwork = { bannerUrl: string | null; logoUrl: string | null };

// Raven onboarding stores PNG/JPEG/WebP uploads as data URLs. Never mirror an
// arbitrary remote URL or pass inline data, HTML or SVG to Discord.
function dimensions(bytes: Buffer, format: string | undefined) {
  if (format === "png" && bytes.length >= 24)
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  if (format === "webp" && bytes.length >= 30) {
    const kind = bytes.toString("ascii", 12, 16);
    if (kind === "VP8X")
      return [1 + bytes.readUIntLE(24, 3), 1 + bytes.readUIntLE(27, 3)];
    if (kind === "VP8L" && bytes[20] === 0x2f) {
      const v = bytes.readUInt32LE(21);
      return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)];
    }
    if (kind === "VP8 ")
      return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
  }
  if (format === "jpeg") {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1] ?? 0;
      const size = bytes.readUInt16BE(i + 2);
      if (size < 2) return null;
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 &&
          marker !== 0xc8 && marker !== 0xcc)
        return [bytes.readUInt16BE(i + 7), bytes.readUInt16BE(i + 5)];
      i += 2 + size;
    }
  }
  return null;
}

function upload(raw: string | null) {
  if (!raw || raw.length > 1_500_000) return null;
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(raw);
  if (!match) return null;
  const [, format, data] = match;
  if (!data || data.length % 4) return null;
  const bytes = Buffer.from(data, "base64");
  if (bytes.length < 32 || bytes.toString("base64") !== data) return null;
  if (format === "png" && (bytes.toString("hex", 0, 8) !== "89504e470d0a1a0a" ||
      bytes.toString("ascii", 12, 16) !== "IHDR" || bytes.toString("ascii", bytes.length - 8, bytes.length - 4) !== "IEND")) return null;
  if (format === "jpeg" && (bytes.toString("hex", 0, 3) !== "ffd8ff" || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9)) return null;
  if (format === "webp" && (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.readUInt32LE(4) !== bytes.length - 8 ||
      bytes.toString("ascii", 8, 15) !== "WEBPVP8")) return null;
  const dims = dimensions(bytes, format);
  if (!dims || (dims[0] ?? 0) < 640 || (dims[1] ?? 0) < 360) return null;
  const filename = createHash("sha256").update(bytes).digest("hex") + "." + (format === "jpeg" ? "jpg" : format);
  return { bytes, filename, mime: "image/" + format };
}

export function projectCover(project: Artwork) {
  return upload(project.bannerUrl) ?? upload(project.logoUrl);
}

export function defaultCover(id: string) {
  // The source UUID supplies the randomness. Preview, confirmation and retries
  // must agree, even across server restarts. No draw input or winner data used.
  const index = createHash("sha256").update("raven-omen-v1/" + id).digest().readUInt8(0) % 2;
  return index === 0 ? "/omens/dawn.jpg" : "/omens/aurora.jpg";
}

// Resolve only the two packaged files or validated bytes from this project.
// The public URL is for preview. Discord receives the reviewed bytes directly.
export function postCover(id: string, projectId: string, artwork: Artwork) {
  const file = projectCover(artwork);
  if (file) return { ...file, path: "/api/discord/site-posts/covers/" + projectId + "/" + file.filename };
  const path = defaultCover(id);
  const bytes = readFileSync(new URL("../../../web/public" + path, import.meta.url));
  if (bytes.length < 32 || bytes.length > 1_500_000 || bytes.toString("hex", 0, 3) !== "ffd8ff" || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9)
    throw new Error("Missing or invalid Raven cover");
  const dd = dimensions(bytes, "jpeg");
  if (!dd || (dd[0] ?? 0) < 640 || (dd[1] ?? 0) < 360) throw new Error("Raven cover too small");
  const filename = createHash("sha256").update(bytes).digest("hex") + ".jpg";
  return { bytes, filename, mime: "image/jpeg", path };
}
export type PostCover = ReturnType<typeof postCover>;
