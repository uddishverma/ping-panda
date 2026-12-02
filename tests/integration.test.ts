import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.SQLITE_PATH = join(
  mkdtempSync(join(tmpdir(), "portfolio-test-")),
  "test.db",
);
process.env.AUTH_MODE = "local";
process.env.ALLOW_LOCAL_AUTH = "true";
delete process.env.DATABASE_URL;
const { app } = await import("../src/lib/server");
async function request(
  path: string,
  cookie = "",
  body?: unknown,
  method?: string,
) {
  return app.request("http://localhost/api" + path, {
    method: method || (body ? "POST" : "GET"),
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
    },
    body:
      body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
}
async function account() {
  const response = await request("/auth", "", {
    email: crypto.randomUUID() + "@test.example",
    password: "a secure test password",
    register: true,
  });
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie")!.split(";")[0];
}
test("anonymous access is denied and sessions are revoked", async () => {
  assert.equal((await request("/workspace")).status, 401);
  const cookie = await account();
  assert.equal((await request("/workspace", cookie)).status, 200);
  await request("/logout", cookie, {});
  assert.equal((await request("/workspace", cookie)).status, 401);
});
test("usage counters are atomic and bounded", async () => {
  const { reserve, get } = await import("../src/lib/db");
  const id = "test-quota:" + crypto.randomUUID();
  const results = await Promise.all(
    Array.from({ length: 30 }, () => reserve(id, "test", 7)),
  );
  assert.equal(results.filter(Boolean).length, 7);
  assert.equal((await get(id))?.payload, "7");
});

test("signed intake deduplicates, rejects tampering, and persists simulated delivery", async () => {
  const { createHmac } = await import("node:crypto");
  const a = await account(),
    b = await account();
  const c = await request("/workspace/channels", a, {
    name: "Test",
    category: "signup",
    webhook: "",
  });
  assert.equal(c.status, 201);
  const channel = await c.json();
  const event = {
    id: crypto.randomUUID(),
    title: "Hello",
    category: "signup",
    description: "Test event",
  };
  const raw = JSON.stringify(event),
    timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", channel.secret)
    .update(timestamp + "." + raw)
    .digest("hex");
  const ingest = () =>
    app.request("http://localhost/api/ingest/" + channel.id, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-panda-timestamp": timestamp,
        "x-panda-signature": signature,
      },
      body: raw,
    });
  assert.equal((await ingest()).status, 202);
  assert.equal((await ingest()).status, 200);
  assert.equal(
    (
      await app.request("http://localhost/api/ingest/" + channel.id, {
        method: "POST",
        body: raw,
      })
    ).status,
    401,
  );
  await request("/workspace/drain", a, {});
  let data = await (await request("/workspace", a)).json();
  assert.equal(data.events.length, 1);
  assert.equal((await request("/workspace/events",b,{channelId:channel.id,event})).status,404);
  assert.equal(data.events[0].status, "simulated");
  assert.equal(data.channels[0].secret, undefined);
  assert.equal(data.channels[0].webhook, undefined);
  assert.equal(
    (await (await request("/workspace", b)).json()).events.length,
    0,
  );
  assert.equal(
    (
      await request("/workspace/events", b, {
        channelId: channel.id,
        event: { ...event, id: crypto.randomUUID() },
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await request("/workspace/events", a, {
        channelId: channel.id,
        event: { ...event, title: "Changed" },
      })
    ).status,
    409,
  );
});
test("worker and billing fail closed without credentials", async () => {
  assert.equal((await request("/worker", "", {})).status, 401);
  assert.equal((await request("/stripe", "", {})).status, 503);
  assert.equal(
    (await request("/workspace/checkout", await account(), {})).status,
    503,
  );
});
