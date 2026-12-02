"use client";
import { useEffect, useState } from "react";
import { Session, api } from "@/components/session";
function Dashboard() {
  const [data, setData] = useState<any>({
      channels: [],
      events: [],
      plan: "free",
      mode: "demo",
      role: "member",
    }),
    [error, setError] = useState(""),
    [secret, setSecret] = useState<any>(null),
    [busy, setBusy] = useState(false),
    [filter, setFilter] = useState("all");
  async function refresh() {
    setData(await api("/workspace"));
  }
  useEffect(() => {
    refresh().catch((e) => setError(e.message));
  }, []);
  async function action(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const done = data.events.filter(
    (e: any) => e.status === "delivered" || e.status === "simulated",
  );
  return (
    <>
      <section className="hero" id="overview">
        <p className="eyebrow">Small events. Big awareness.</p>
        <h1>
          Your product speaks.
          <br />
          Give it a channel.
        </h1>
        <p>
          Route signups, milestones and operational alerts into Discord. Track
          every event from intake to delivery.
        </p>
      </section>
      <div className="stats">
        <div className="stat">
          <span>Events received</span>
          <strong>{data.events.length}</strong>
        </div>
        <div className="stat">
          <span>
            {data.mode === "demo" ? "Simulated deliveries" : "Delivered events"}
          </span>
          <strong>{done.length}</strong>
        </div>
        <div className="stat">
          <span>{data.plan === "pro" ? "Pro" : "Free"} monthly allowance</span>
          <strong>{data.plan === "pro" ? "10,000" : "100"}</strong>
        </div>
      </div>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      <div className="grid">
        <div>
          <section className="card" id="create">
            <div className="row">
              <h2>Create a channel</h2>
              <span className="tag">{data.channels.length} configured</span>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                action(async () => {
                  setSecret(
                    await api("/workspace/channels", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(Object.fromEntries(f)),
                    }),
                  );
                });
              }}
            >
              <label>
                Channel name
                <input
                  name="name"
                  placeholder="Product milestones"
                  required
                  maxLength={60}
                />
              </label>
              <label>
                Category filter (optional)
                <input
                  name="category"
                  placeholder="signup"
                  pattern="[a-zA-Z0-9_-]*"
                  maxLength={40}
                />
              </label>
              <label>
                Discord webhook URL
                <input
                  name="webhook"
                  type="url"
                  placeholder={
                    data.mode === "demo"
                      ? "Optional in demo mode"
                      : "https://discord.com/api/webhooks/…"
                  }
                  required={data.mode !== "demo"}
                />
              </label>
              <button disabled={busy || data.role !== "admin"}>
                Create channel
              </button>
              {data.role !== "admin" && (
                <p className="muted">
                  An organization admin can configure channels.
                </p>
              )}
            </form>
            {secret && (
              <div className="notice">
                <b>Save your signing secret now</b>
                <p>It is shown only once. Keep it server-side.</p>
                <pre>{secret.secret}</pre>
                <label>
                  Webhook endpoint
                  <input
                    readOnly
                    value={location.origin + "/api/ingest/" + secret.id}
                  />
                </label>
                <button className="secondary" onClick={() => setSecret(null)}>
                  I saved the secret
                </button>
              </div>
            )}
          </section>
          <section className="card">
            <h2>Send a test event</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                action(async () => {
                  await api("/workspace/events", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      channelId: f.get("channelId"),
                      event: {
                        id: crypto.randomUUID(),
                        title: f.get("title"),
                        description: f.get("description"),
                        category: f.get("category"),
                      },
                    }),
                  });
                  await api("/workspace/drain", { method: "POST" });
                });
              }}
            >
              <label>
                Destination
                <select name="channelId" required>
                  <option value="">Choose a channel</option>
                  {data.channels.map((c: any) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.category ? " · " + c.category : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Event title
                <input
                  name="title"
                  placeholder="A new member joined your community"
                  required
                  maxLength={200}
                />
              </label>
              <label>
                Category
                <input
                  name="category"
                  defaultValue="signup"
                  required
                  pattern="[a-zA-Z0-9_-]+"
                  maxLength={40}
                />
              </label>
              <label>
                Details
                <textarea
                  name="description"
                  placeholder="Useful context for the team…"
                  maxLength={2000}
                />
              </label>
              <button disabled={busy || !data.channels.length}>
                {busy
                  ? "Working…"
                  : data.mode === "demo"
                    ? "Simulate event"
                    : "Send to Discord"}
              </button>
            </form>
            <div className="notice">
              {data.mode === "demo"
                ? "Demo events are stored and simulated locally. No external Discord messages are sent."
                : "Live delivery is enabled. Test events send real Discord messages."}
            </div>
          </section>
          <section className="card" id="guide">
            <h2>Connect your product</h2>
            <p className="muted">
              Sign the exact JSON body with HMAC-SHA256 using your channel
              secret. Include a timestamp and a unique event ID. Repeated IDs
              are deduplicated.
            </p>
            <pre>{`POST /api/ingest/:channelId
x-panda-timestamp: <unix seconds>
x-panda-signature: <hmac(secret, timestamp + '.' + body)>`}</pre>
            <p>
              Use <code>scripts/send-event.mjs</code> for a ready-to-run client.
              A scheduled worker processes the durable delivery queue.
            </p>
            <div className="row">
              <button
                disabled={busy || data.role !== "admin"}
                onClick={() =>
                  action(async () => {
                    const result = await api("/workspace/checkout", {
                      method: "POST",
                    });
                    location.assign(result.url);
                  })
                }
              >
                Upgrade with Stripe
              </button>
              <button
                className="secondary"
                disabled={busy || data.role !== "admin"}
                onClick={() =>
                  action(async () => {
                    const result = await api("/workspace/portal", {
                      method: "POST",
                    });
                    location.assign(result.url);
                  })
                }
              >
                Manage billing
              </button>
            </div>
            <small>
              Billing requires configured Stripe credentials. It never activates
              a paid plan in demo mode.
            </small>
          </section>
        </div>
        <section className="card" id="activity">
          <div className="row">
            <h2>Event feed</h2>
            <button
              className="secondary"
              disabled={busy}
              onClick={() =>
                action(async () => {
                  await api("/workspace/drain", { method: "POST" });
                })
              }
            >
              Process queue
            </button>
          </div>
          <label>
            Delivery status
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="all">All events</option>
              {["pending", "sending", "simulated", "delivered", "failed"].map(
                (s) => (
                  <option key={s}>{s}</option>
                ),
              )}
            </select>
          </label>
          {!data.events.length && (
            <div className="empty">
              Quiet for now.
              <br />
              Create a channel and send your first event.
            </div>
          )}
          {data.events
            .filter((e: any) => filter === "all" || e.status === filter)
            .map((item: any) => (
              <article className="entry" key={item.id}>
                <div className="row">
                  <h3>{item.event.title}</h3>
                  <span className="tag">{item.status}</span>
                </div>
                <p className="muted">
                  {item.event.description || "No extra details"}
                </p>
                <small>
                  {item.event.category} ·{" "}
                  {new Date(item.createdAt).toLocaleString()} · {item.attempts}
                  /5 attempts
                </small>
                {item.detail && <p className="notice">{item.detail}</p>}
                <details>
                  <summary>Inspect payload</summary>
                  <pre>{JSON.stringify(item.event, null, 2)}</pre>
                </details>
                {item.status === "failed" && (
                  <button
                    disabled={busy || item.attempts >= 5}
                    className="secondary"
                    onClick={() =>
                      action(async () => {
                        await api(
                          "/workspace/retry/" + encodeURIComponent(item.id),
                          { method: "POST" },
                        );
                      })
                    }
                  >
                    Retry delivery
                  </button>
                )}
              </article>
            ))}
        </section>
      </div>
    </>
  );
}
export default function Page() {
  return (
    <Session title="Ping Panda" icon="◉">
      <Dashboard />
    </Session>
  );
}
