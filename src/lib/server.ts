import { randomUUID, randomBytes, timingSafeEqual } from "node:crypto";
import Stripe from "stripe";
import { base, requireActor } from "./api-base";
import {
  get,
  list,
  insert,
  save,
  remove,
  unpack,
  reserve,
  release,
} from "./db";
import {
  channelSchema,
  eventSchema,
  validDiscordUrl,
  verifySignature,
} from "./events";
import { encrypt, decrypt } from "./secrets";
import { drain, deliver } from "./delivery";
export const app = base();
const stripe = () => new Stripe(process.env.STRIPE_SECRET_KEY!);
app.use("/workspace/*", requireActor);
app.use("/workspace", requireActor);
app.get("/workspace", async (c) => {
  const { tenant, role } = c.get("actor");
  const channels = unpack<any>(await list(tenant, "channel")).map(
    ({ webhook, secret, ...safe }) => safe,
  );
  const events = unpack<any>(await list(tenant, "event"));
  const plan = await get("plan:" + tenant);
  return c.json({
    channels,
    events,
    role,
    plan: plan ? JSON.parse(plan.payload).plan : "free",
    mode: process.env.DELIVERY_MODE || "demo",
  });
});
app.post("/workspace/channels", async (c) => {
  const { tenant, role } = c.get("actor");
  if (role !== "admin") return c.json({ error: "Admin role required" }, 403);
  const parsed = channelSchema.safeParse(await c.req.json());
  if (!parsed.success)
    return c.json(
      {
        error:
          "Use a name (1–60 characters) and an optional alphanumeric category",
      },
      400,
    );
  const input = parsed.data;
  if (
    process.env.DELIVERY_MODE === "discord" &&
    !validDiscordUrl(input.webhook)
  )
    return c.json({ error: "Use a valid discord.com webhook URL" }, 400);
  const id = randomUUID(),
    secret = randomBytes(32).toString("hex");
  const channel = {
    id,
    name: input.name,
    category: input.category,
    webhook: encrypt(input.webhook),
    secret: encrypt(secret),
    createdAt: new Date().toISOString(),
  };
  await save({ id, tenant, kind: "channel", payload: JSON.stringify(channel) });
  return c.json({ id, secret }, 201);
});
async function enqueue(tenant: string, channelId: string, body: unknown) {
  const event = eventSchema.parse(body);
  const id = "event:" + channelId + ":" + event.id;
  const existing = await get(id);
  if (existing && existing.tenant !== tenant) return {status:404,error:"Channel not found"};
  if (existing) {
    const prior = JSON.parse(existing.payload);
    if (JSON.stringify(prior.event) !== JSON.stringify(event))
      return {
        status: 409,
        error: "Idempotency ID already used with a different payload",
      };
    return { status: 200, item: prior };
  }
  const channel = await get(channelId);
  if (!channel || channel.tenant !== tenant || channel.kind !== "channel")
    return { status: 404, error: "Channel not found" };
  const config = JSON.parse(channel.payload);
  if (config.category && config.category !== event.category)
    return {
      status: 400,
      error: "Event category does not match channel filter",
    };
  const plan = await get("plan:" + tenant);
  const limit = plan && JSON.parse(plan.payload).plan === "pro" ? 10000 : 100;
  const month = new Date().toISOString().slice(0, 7);
  const reserved = `usage:${tenant}:${month}`;
  if (!(await reserve(reserved, tenant, limit)))
    return { status: 429, error: "Monthly event allowance reached" };
  const item = {
    id,
    channelId,
    event,
    status: "pending",
    attempts: 0,
    createdAt: new Date().toISOString(),
    nextAttempt: 0,
  };
  if (
    !(await insert({
      id,
      tenant,
      kind: "event",
      payload: JSON.stringify(item),
    }))
  ) {
    await release(reserved);
    return { status: 200, item: JSON.parse((await get(id))!.payload) };
  }
  await save({
    id: "queue:" + tenant,
    tenant: "system",
    kind: "queue",
    payload: JSON.stringify({ tenant }),
  });
  return { status: 202, item };
}
app.post("/workspace/events", async (c) => {
  const body = await c.req.json();
  const parsed = eventSchema.safeParse(body.event);
  if (!parsed.success || typeof body.channelId !== "string")
    return c.json({ error: "Valid channel and event required" }, 400);
  const result = await enqueue(
    c.get("actor").tenant,
    body.channelId,
    parsed.data,
  );
  return c.json(result, result.status as 200);
});
app.post("/workspace/drain", async (c) =>
  c.json({ processed: await drain(c.get("actor").tenant) }),
);
app.post("/workspace/retry/:id", async (c) => {
  const row = await get(c.req.param("id"));
  if (!row || row.tenant !== c.get("actor").tenant || row.kind !== "event")
    return c.json({ error: "Not found" }, 404);
  const item = JSON.parse(row.payload);
  if (item.status !== "failed")
    return c.json({ error: "Only failed deliveries can be retried" }, 409);
  if (item.attempts >= 5)
    return c.json(
      {
        error:
          "Five-attempt limit reached. Investigate before resending with a new event ID.",
      },
      409,
    );
  return c.json({ item: await deliver(row.tenant, row.id) });
});
app.post("/ingest/:id", async (c) => {
  const channel = await get(c.req.param("id"));
  if (!channel || channel.kind !== "channel")
    return c.json({ error: "Invalid webhook" }, 401);
  const raw = await c.req.text();
  if (raw.length > 10000) return c.json({ error: "Payload too large" }, 413);
  const config = JSON.parse(channel.payload);
  if (
    !verifySignature(
      decrypt(config.secret),
      raw,
      c.req.header("x-panda-timestamp") || "",
      c.req.header("x-panda-signature") || "",
    )
  )
    return c.json({ error: "Invalid or expired signature" }, 401);
  let body;
  try {
    body = eventSchema.parse(JSON.parse(raw));
  } catch {
    return c.json({ error: "Invalid event" }, 400);
  }
  const result = await enqueue(channel.tenant, channel.id, body);
  return c.json(result, result.status as 200);
});
app.post("/worker", async (c) => {
  const actual = c.req.header("authorization") || "",
    expected = "Bearer " + (process.env.WORKER_TOKEN || "");
  if (
    !process.env.WORKER_TOKEN ||
    actual.length !== expected.length ||
    !timingSafeEqual(Buffer.from(actual), Buffer.from(expected))
  )
    return c.json({ error: "Unauthorized" }, 401);
  let processed = 0;
  for (const q of unpack<any>(await list("system", "queue")))
    processed += await drain(q.tenant);
  return c.json({ processed });
});
app.post("/workspace/checkout", async (c) => {
  const actor = c.get("actor");
  if (actor.role !== "admin")
    return c.json({ error: "Admin role required" }, 403);
  if (
    !process.env.STRIPE_SECRET_KEY ||
    !process.env.STRIPE_PRICE_ID ||
    !process.env.APP_URL
  )
    return c.json(
      { error: "Billing is not configured. No charge was created." },
      503,
    );
  const existing = await get("plan:" + actor.tenant);
  if (existing && JSON.parse(existing.payload).plan === "pro")
    return c.json({ error: "Already subscribed. Use Manage billing." }, 409);
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    line_items: [{ price: process.env.STRIPE_PRICE_ID, quantity: 1 }],
    client_reference_id: actor.tenant,
    subscription_data: { metadata: { tenant: actor.tenant } },
    success_url: process.env.APP_URL + "/?billing=success",
    cancel_url: process.env.APP_URL + "/?billing=cancelled",
  });
  return c.json({ url: session.url });
});
app.post("/workspace/portal", async (c) => {
  const actor = c.get("actor");
  if (actor.role !== "admin")
    return c.json({ error: "Admin role required" }, 403);
  const row = await get("plan:" + actor.tenant);
  const customer = row && JSON.parse(row.payload).customer;
  if (!customer || !process.env.STRIPE_SECRET_KEY || !process.env.APP_URL)
    return c.json({ error: "No billing account available" }, 400);
  const session = await stripe().billingPortal.sessions.create({
    customer,
    return_url: process.env.APP_URL,
  });
  return c.json({ url: session.url });
});
app.post("/stripe", async (c) => {
  if (!process.env.STRIPE_WEBHOOK_SECRET || !process.env.STRIPE_SECRET_KEY)
    return c.json({ error: "Billing not configured" }, 503);
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(
      await c.req.text(),
      c.req.header("stripe-signature") || "",
      process.env.STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    return c.json({ error: "Invalid Stripe signature" }, 400);
  }
  if (
    [
      "customer.subscription.created",
      "customer.subscription.updated",
      "customer.subscription.deleted",
    ].includes(event.type)
  ) {
    const snapshot = event.data.object as Stripe.Subscription;
    const sub = await stripe().subscriptions.retrieve(snapshot.id);
    const tenant = sub.metadata.tenant;
    if (tenant) {
      const active =
        ["active", "trialing"].includes(sub.status) &&
        sub.items.data.some((x) => x.price.id === process.env.STRIPE_PRICE_ID);
      await save({
        id: "plan:" + tenant,
        tenant,
        kind: "plan",
        payload: JSON.stringify({
          plan: active ? "pro" : "free",
          customer:
            typeof sub.customer === "string" ? sub.customer : sub.customer.id,
          subscription: sub.id,
        }),
      });
    }
  }
  return c.json({ received: true });
});
export type AppType = typeof app;
