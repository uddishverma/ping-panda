"use client";
import { useState, useEffect, type ReactNode } from "react";
import { UserButton, OrganizationSwitcher } from "@clerk/nextjs";
export async function api(path: string, init?: RequestInit) {
  const res = await fetch("/api" + path, init);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}
export function Session({
  children,
  title,
  icon,
}: {
  children: ReactNode;
  title: string;
  icon: string;
}) {
  const [me, setMe] = useState<any>(null),
    [error, setError] = useState(""),
    [register, setRegister] = useState(false),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    api("/me")
      .then(setMe)
      .catch((e) => setError(e.message));
  }, []);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    try {
      await api("/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: form.get("email"),
          password: form.get("password"),
          register,
        }),
      });
      setMe(await api("/me"));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!me)
    return <main aria-live="polite">{error || "Loading workspace…"}</main>;
  if (!me.actor)
    return (
      <main className="auth">
        <span className="logo">{icon}</span>
        <p className="eyebrow">Your next workflow starts here</p>
        <h1>{title}</h1>
        <p className="muted">
          A private workspace. Useful signals. Less busywork.
        </p>
        <div className="card">
          {me.auth === "clerk" ? (
            <a href="/sign-in">Continue to secure sign-in</a>
          ) : (
            <form onSubmit={submit}>
              <h2>{register ? "Create your account" : "Welcome back"}</h2>
              <label>
                Email
                <input
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                />
              </label>
              <label>
                Password
                <input
                  name="password"
                  type="password"
                  minLength={12}
                  maxLength={128}
                  required
                  autoComplete={register ? "new-password" : "current-password"}
                />
              </label>
              <small>
                At least 12 characters. Local accounts stay on this server.
              </small>
              <p />
              <button disabled={busy}>
                {busy
                  ? "Please wait…"
                  : register
                    ? "Create workspace"
                    : "Sign in"}
              </button>
              <p />
              <button
                type="button"
                className="secondary"
                onClick={() => setRegister(!register)}
              >
                {register ? "Use existing account" : "Create an account"}
              </button>
            </form>
          )}
          {error && (
            <p role="alert" className="notice error">
              {error}
            </p>
          )}
        </div>
        <div className="notice">
          Local demo is available without external credentials. Integration
          results are labeled by their actual source.
        </div>
      </main>
    );
  return (
    <div className="shell">
      <aside>
        <a className="brand" href="/">
          <span className="logo">{icon}</span>
          {title}
        </a>
        <nav>
          <a href="#overview">Overview</a>
          <a href="#create">Create</a>
          <a href="#activity">Activity</a>
          <a href="#guide">Integration guide</a>
        </nav>
        <div className="foot">
          Built for clarity.
          <br />
          Your workspace, your data.
        </div>
      </aside>
      <main>
        <div className="top">
          <span className="muted">Workspace / Overview</span>
          <div className="row">
            <span className="tag">
              {me.mode === "demo" ? "Demo mode" : me.mode} · {me.actor.role}
            </span>
            {me.auth === "clerk" ? (
              <>
                <OrganizationSwitcher />
                <UserButton />
              </>
            ) : (
              <button
                className="secondary"
                onClick={async () => {
                  await api("/logout", { method: "POST" });
                  location.reload();
                }}
              >
                Sign out
              </button>
            )}
          </div>
        </div>
        {children}
      </main>
    </div>
  );
}
