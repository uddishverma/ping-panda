import {
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { auth } from "@clerk/nextjs/server";
import { get, insert, save, remove } from "./db";
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export function passwordHash(
  password: string,
  salt = randomBytes(16).toString("hex"),
) {
  return salt + ":" + scryptSync(password, salt, 64).toString("hex");
}
export function passwordMatches(password: string, stored: string) {
  const [salt, key] = stored.split(":");
  return timingSafeEqual(
    Buffer.from(key, "hex"),
    Buffer.from(passwordHash(password, salt).split(":")[1], "hex"),
  );
}
export type Identity = {
  tenant: string;
  user: string;
  role: "admin" | "member";
};
export async function identity(request: Request): Promise<Identity | null> {
  if (process.env.AUTH_MODE === "clerk") {
    const a = await auth();
    return a.userId
      ? {
          user: a.userId,
          tenant: a.orgId || a.userId,
          role: !a.orgId || a.orgRole === "org:admin" ? "admin" : "member",
        }
      : null;
  }
  if (
    process.env.NODE_ENV === "production" &&
    process.env.ALLOW_LOCAL_AUTH !== "true"
  )
    throw new Error(
      "Set AUTH_MODE=clerk for production or explicitly enable ALLOW_LOCAL_AUTH for private self-hosting",
    );
  const token = request.headers
    .get("cookie")
    ?.split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith("session="))
    ?.slice(8);
  if (!token) return null;
  const row = await get("session:" + hash(token));
  if (!row) return null;
  const data = JSON.parse(row.payload);
  if (data.expires < Date.now()) {
    await remove(row.id);
    return null;
  }
  return { tenant: data.user, user: data.user, role: "admin" };
}
export async function login(
  email: string,
  password: string,
  register: boolean,
) {
  const id = "user:" + hash(email.toLowerCase());
  if (register) {
    if (
      !(await insert({
        id,
        tenant: id,
        kind: "user",
        payload: JSON.stringify({ password: passwordHash(password) }),
      }))
    )
      throw new Error("Unable to create account");
  }
  const user = await get(id);
  if (!user || !passwordMatches(password, JSON.parse(user.payload).password))
    throw new Error("Invalid email or password");
  const token = randomBytes(32).toString("hex");
  await save({
    id: "session:" + hash(token),
    tenant: id,
    kind: "session",
    payload: JSON.stringify({ user: id, expires: Date.now() + 7 * 86400000 }),
  });
  return token;
}
export async function logout(req: Request) {
  const token = req.headers
    .get("cookie")
    ?.split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith("session="))
    ?.slice(8);
  if (token) await remove("session:" + hash(token));
}
export function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  return (
    !origin ||
    origin === new URL(req.url).origin ||
    origin === new URL(req.url).protocol + "//" + req.headers.get("host") ||
    origin === process.env.APP_URL
  );
}
