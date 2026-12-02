import { get, list, save, unpack, compareAndSwap } from "./db";
import { decrypt } from "./secrets";
import { discordPayload, validDiscordUrl } from "./events";
export async function deliver(tenant: string, id: string) {
  const row = await get(id);
  if (!row || row.tenant !== tenant || row.kind !== "event") return null;
  const item = JSON.parse(row.payload);
  if (
    !["pending", "failed"].includes(item.status) ||
    item.attempts >= 5 ||
    item.nextAttempt > Date.now()
  )
    return item;
  const channel = await get(item.channelId);
  if (!channel || channel.tenant !== tenant) return null;
  const config = JSON.parse(channel.payload);
  const claimed = {
    ...item,
    status: "sending",
    attempts: item.attempts + 1,
    startedAt: Date.now(),
    nextAttempt: 0,
  };
  if (!(await compareAndSwap(row, JSON.stringify(claimed)))) return null;
  try {
    if ((process.env.DELIVERY_MODE || "demo") === "demo") {
      claimed.status = "simulated";
      claimed.detail = "Recorded locally. No Discord message was sent.";
    } else {
      const url = decrypt(config.webhook);
      if (!validDiscordUrl(url)) throw new Error("Invalid Discord webhook");
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(discordPayload(item.event)),
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) {
        const retry = Number(response.headers.get("retry-after") || 0);
        claimed.nextAttempt =
          Date.now() +
          Math.min(
            Math.max(retry * 1000, 2 ** claimed.attempts * 1000),
            3600000,
          );
        throw new Error(`Discord returned HTTP ${response.status}`);
      }
      claimed.status = "delivered";
      claimed.detail = "Discord accepted this event.";
    }
  } catch (e) {
    claimed.status = "failed";
    claimed.detail =
      e instanceof Error && /^Discord returned/.test(e.message)
        ? e.message
        : "Delivery failed; check webhook configuration.";
    claimed.nextAttempt =
      claimed.nextAttempt || Date.now() + 2 ** claimed.attempts * 1000;
  }
  claimed.updatedAt = new Date().toISOString();
  await save({ ...row, payload: JSON.stringify(claimed) });
  return claimed;
}
export async function drain(tenant: string) {
  const rows = unpack<any>(await list(tenant, "event"));
  let processed = 0;
  for (const row of rows
    .filter((x) => ["pending", "failed"].includes(x.status) && x.attempts < 5 && x.nextAttempt <= Date.now())
    .sort((a,b) => a.createdAt.localeCompare(b.createdAt))
    .slice(0, 20)) {
    await deliver(tenant, row.id);
    processed++;
  }
  return processed;
}
