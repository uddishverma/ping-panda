import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
function key() {
  let raw = process.env.ENCRYPTION_KEY;
  if (!raw) {
    if (process.env.DELIVERY_MODE === "discord")
      throw new Error("ENCRYPTION_KEY is required for live delivery");
    mkdirSync("data", { recursive: true });
    try {
      raw = readFileSync("data/encryption.key", "utf8");
    } catch {
      raw = randomBytes(32).toString("hex");
      try {
        writeFileSync("data/encryption.key", raw, { flag: "wx", mode: 0o600 });
      } catch {
        raw = readFileSync("data/encryption.key", "utf8");
      }
    }
  }
  if (!/^[a-f0-9]{64}$/i.test(raw))
    throw new Error("ENCRYPTION_KEY must contain 64 hex characters");
  return Buffer.from(raw, "hex");
}
export function encrypt(value: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [
    iv.toString("hex"),
    cipher.getAuthTag().toString("hex"),
    body.toString("hex"),
  ].join(":");
}
export function decrypt(value: string) {
  const [iv, tag, body] = value.split(":");
  const cipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "hex"));
  cipher.setAuthTag(Buffer.from(tag, "hex"));
  return Buffer.concat([
    cipher.update(Buffer.from(body, "hex")),
    cipher.final(),
  ]).toString("utf8");
}
