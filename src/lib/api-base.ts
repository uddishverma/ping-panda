import { Hono, type Context, type Next } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { identity, login, logout, sameOrigin, type Identity } from "./auth";
export type Env = { Variables: { actor: Identity } };
export function base() {
  const app = new Hono<Env>().basePath("/api");
  app.use(
    "*",
    bodyLimit({
      maxSize: 22 * 1024 * 1024,
      onError: (c) => c.json({ error: "Request body too large" }, 413),
    }),
  );
  app.onError((e, c) => {
    console.error(e instanceof Error ? e.message : "Request failed");
    return c.json(
      { error: "Request failed. Check server configuration or try again." },
      500,
    );
  });
  app.use("*", async (c, next) => {
    if (!["GET", "HEAD"].includes(c.req.method) && !sameOrigin(c.req.raw))
      return c.json({ error: "Origin rejected" }, 403);
    await next();
  });
  app.get("/health", (c) => c.json({ ok: true }));
  app.post("/auth", async (c) => {
    if (process.env.AUTH_MODE === "clerk")
      return c.json({ error: "Use Clerk sign-in" }, 400);
    const input = z
      .object({
        email: z.email().max(254),
        password: z.string().min(12).max(128),
        register: z.boolean(),
      })
      .safeParse(await c.req.json());
    if (!input.success)
      return c.json(
        { error: "Use a valid email and a password with 12â€“128 characters." },
        400,
      );
    // Persisted fixed-window limiter, keyed by email; limits guessing without trusting forwarded IP headers.
    const { reserve } = await import("./db");
    const { hash } = await import("./auth");
    const id =
      "login-limit:" +
      hash(input.data.email.toLowerCase()) +
      ":" +
      Math.floor(Date.now() / 900000);
    if (!(await reserve(id, "system", 10)))
      return c.json(
        { error: "Too many attempts. Try again in 15 minutes." },
        429,
      );
    try {
      const token = await login(
        input.data.email,
        input.data.password,
        input.data.register,
      );
      c.header(
        "Set-Cookie",
        `session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
      );
      return c.json({ ok: true });
    } catch {
      return c.json(
        { error: "Unable to sign in or register. Check your details." },
        401,
      );
    }
  });
  app.post("/logout", async (c) => {
    await logout(c.req.raw);
    c.header(
      "Set-Cookie",
      "session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
    );
    return c.json({ ok: true });
  });
  app.get("/me", async (c) => {
    const actor = await identity(c.req.raw);
    return c.json({
      actor,
      auth: process.env.AUTH_MODE || "local",
      mode: process.env.INFERENCE_MODE || process.env.DELIVERY_MODE || "demo",
    });
  });
  return app;
}
export async function requireActor(c: Context<Env>, next: Next) {
  const actor = await identity(c.req.raw);
  if (!actor) return c.json({ error: "Sign in required" }, 401);
  c.set("actor", actor);
  await next();
}
