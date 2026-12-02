import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  validDiscordUrl,
  verifySignature,
  eventSchema,
  discordPayload,
} from "../src/lib/events";
test("Discord destinations reject SSRF and lookalike domains", () => {
  assert.ok(validDiscordUrl("https://discord.com/api/webhooks/123/token"));
  for (const url of [
    "http://discord.com/api/webhooks/123/token",
    "https://discord.com.evil.test/api/webhooks/123/token",
    "https://127.0.0.1/api/webhooks/123/token",
    "https://discord.com:444/api/webhooks/123/token",
    "https://user@discord.com/api/webhooks/123/token",
  ])
    assert.equal(validDiscordUrl(url), false);
});
test("signatures bind body and timestamp and expire after five minutes", () => {
  const now = Date.now(),
    t = String(Math.floor(now / 1000)),
    body = '{"hello":1}',
    secret = "test";
  const signature = createHmac("sha256", secret)
    .update(t + "." + body)
    .digest("hex");
  assert.ok(verifySignature(secret, body, t, signature, now));
  assert.equal(verifySignature(secret, body + "x", t, signature, now), false);
  assert.equal(
    verifySignature(secret, body, t, signature, now + 301000),
    false,
  );
});
test("schema validates event IDs and disables Discord mentions", () => {
  assert.equal(
    eventSchema.safeParse({ id: "bad", title: "test" }).success,
    false,
  );
  const event = eventSchema.parse({
    id: "00000000-0000-4000-8000-000000000000",
    title: "@everyone",
  });
  assert.deepEqual(discordPayload(event).allowed_mentions, { parse: [] });
});
