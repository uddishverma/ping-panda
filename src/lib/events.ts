import { z } from "zod";
import { createHmac, timingSafeEqual } from "node:crypto";
export const eventSchema = z
  .object({
    id: z.string().uuid(),
    title: z.string().min(1).max(200),
    description: z.string().max(2000).default(""),
    category: z
      .string()
      .min(1)
      .max(40)
      .regex(/^[a-zA-Z0-9_-]+$/)
      .default("general"),
  })
  .strict();
export const channelSchema = z
  .object({
    name: z.string().min(1).max(60),
    category: z
      .string()
      .max(40)
      .regex(/^[a-zA-Z0-9_-]*$/)
      .default(""),
    webhook: z.string().max(500).default(""),
  })
  .strict();
export function validDiscordUrl(value: string) {
  try {
    const u = new URL(value);
    return (
      u.protocol === "https:" &&
      u.hostname === "discord.com" &&
      !u.port &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      /^\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/.test(u.pathname)
    );
  } catch {
    return false;
  }
}
export function verifySignature(
  secret: string,
  body: string,
  timestamp: string,
  signature: string,
  now = Date.now(),
) {
  const seconds = Number(timestamp);
  if (
    !Number.isFinite(seconds) ||
    Math.abs(now / 1000 - seconds) > 300 ||
    !/^[a-f0-9]{64}$/.test(signature)
  )
    return false;
  const expected = createHmac("sha256", secret)
    .update(timestamp + "." + body)
    .digest("hex");
  return timingSafeEqual(
    Buffer.from(expected, "hex"),
    Buffer.from(signature, "hex"),
  );
}
export function discordPayload(event: z.infer<typeof eventSchema>) {
  return {
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: event.title,
        description: event.description,
        color: 0x9d91ff,
        footer: { text: `Ping Panda · ${event.category} · ${event.id}` },
      },
    ],
  };
}
