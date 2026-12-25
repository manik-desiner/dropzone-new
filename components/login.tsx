import { useState } from "react";
import { X } from "lucide-react";
import { client } from "@/lib/auth-client";

// Turn a Better Auth error into a message that tells the player what to do.
function explain(code: string, message: string, join: boolean): string {
  const c = code.toUpperCase(),
    m = message.toLowerCase();
  if (c.includes("USER_NOT_FOUND") || m.includes("user not found"))
    return "No account uses that email yet. Switch to “Create account” above to make one.";
  if (c.includes("INVALID_EMAIL_OR_PASSWORD") || m.includes("invalid email or password"))
    return "That email and password do not match an account. Check them, or switch to “Create account” above if you are new.";
  if (c.includes("USER_ALREADY_EXISTS") || m.includes("already exists"))
    return "An account with this email already exists. Switch to “Log in” above.";
  if (c.includes("PASSWORD_TOO_SHORT") || m.includes("password"))
    return "Passwords need at least 8 characters.";
  if (c.includes("INVALID_EMAIL") || m.includes("email"))
    return "That email address does not look valid. Check it and try again.";
  if (c.includes("INVALID_ORIGIN") || m.includes("origin"))
    return "This page address is not allowed to sign in. Open the app from its main link and try again.";
  if (c.includes("TOO_MANY") || m.includes("too many"))
    return "Too many attempts. Wait a minute, then try again.";
  return join
    ? "Could not create the account. Check your details and try again."
    : "Could not log in. Check your details and try again.";
}

export default function Login({ close }: { close: (ok: boolean) => void }) {
  const [join, mode] = useState(false),
    [busy, set] = useState(false),
    [error, warn] = useState(""),
    [email, keep] = useState("");
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget,
          fields = new FormData(form),
          mail = String(fields.get("email")).trim(),
          password = String(fields.get("password"));
        keep(mail);
        set(true);
        warn("");
        try {
          const result = join
            ? await client.signUp.email({
                name: String(fields.get("name")).trim(),
                email: mail,
                password,
              })
            : await client.signIn.email({ email: mail, password });
          if (result.error) {
            const err = result.error as { code?: string; message?: string };
            warn(explain(err.code ?? "", err.message ?? "", join));
            return;
          }
          form.reset();
          close(true);
        } catch {
          warn(
            "Could not reach the server. Check your connection and try again.",
          );
        } finally {
          set(false);
        }
      }}
    >
      <div className="flex justify-between">
        <h2>{join ? "Create account" : "Log in"}</h2>
        <button type="button" aria-label="Close" onClick={() => close(false)}>
          <X />
        </button>
      </div>
      <div className="authTabs" role="tablist" aria-label="Account">
        <button
          type="button"
          role="tab"
          aria-selected={!join}
          className={!join ? "active" : undefined}
          onClick={() => {
            mode(false);
            warn("");
          }}
        >
          Log in
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={join}
          className={join ? "active" : undefined}
          onClick={() => {
            mode(true);
            warn("");
          }}
        >
          Create account
        </button>
      </div>
      <p>
        {join
          ? "New here? Pick a player name, email and password (8+ characters) to save your work."
          : "Welcome back. Log in to save your work and reopen it on any device."}
      </p>
      {join && (
        <label>
          Player name
          <input name="name" required maxLength={40} pattern=".*\S.*" />
        </label>
      )}
      <label>
        Email
        <input
          type="email"
          autoComplete="email"
          name="email"
          required
          value={email}
          onChange={(e) => keep(e.target.value)}
        />
      </label>
      <label>
        Password
        <input
          name="password"
          required
          minLength={8}
          maxLength={128}
          placeholder="At least 8 characters"
          type="password"
          autoComplete={join ? "new-password" : "current-password"}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button disabled={busy} className="primary">
        {busy ? "Please wait…" : join ? "Create account" : "Log in"}
      </button>
    </form>
  );
}
