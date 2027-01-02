import { useState } from "react";
import { Eye, EyeOff, X } from "lucide-react";
import { client } from "@/lib/auth-client";

// Turn a Better Auth error into a message that tells the player what to do.
function explain(code: string, message: string, join: boolean): string {
  const c = code.toUpperCase(),
    m = message.toLowerCase();
  // Age gate (also enforced by the server on /sign-up/email).
  if (c.includes("AGE_REQUIRED") || m.includes("18 or older"))
    return "You must be 18 or older to create an account.";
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

export default function Login({
  close,
  initialJoin = false,
  onMode,
}: {
  close: (ok: boolean) => void;
  // Start on the "Create account" tab (the /signup page).
  initialJoin?: boolean;
  // Told when the player switches tabs, so /login and /signup keep the URL
  // in step with the visible form.
  onMode?: (join: boolean) => void;
}) {
  const [join, mode] = useState(initialJoin),
    [busy, set] = useState(false),
    [error, warn] = useState(""),
    [email, keep] = useState(""),
    // Age gate on the Create account tab: "" = not answered yet, so the
    // form asks "Are you 18 or older?" and a "no" stops signup here and on
    // the server (see app/api/auth/[...all]/route.ts).
    [age, setAge] = useState<"" | "yes" | "no">(""),
    // Show / hide the password text (eye button inside the field).
    [showPw, setShowPw] = useState(false);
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
        if (join && age !== "yes") {
          warn(
            age === "no"
              ? "You must be 18 or older to create an account."
              : "Please answer: are you 18 or older?",
          );
          return;
        }
        set(true);
        warn("");
        try {
          const result = join
            ? await client.signUp.email({
                name: String(fields.get("name")).trim(),
                email: mail,
                password,
                // The server refuses any signup without this confirmed flag.
                isAdult: true,
              } as Parameters<typeof client.signUp.email>[0])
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
            onMode?.(false);
            setShowPw(false);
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
            onMode?.(true);
            setShowPw(false);
            warn("");
          }}
        >
          Create account
        </button>
      </div>
      <p>
        {join
          ? "New here? Pick a player name, email and password (8+ characters) to save your work. You must be 18 or older to create an account."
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
        <span className="pwField">
          <input
            name="password"
            required
            minLength={8}
            maxLength={128}
            placeholder="At least 8 characters"
            type={showPw ? "text" : "password"}
            autoComplete={join ? "new-password" : "current-password"}
          />
          <button
            type="button"
            className="pwToggle"
            aria-label={showPw ? "Hide password" : "Show password"}
            aria-pressed={showPw}
            title={showPw ? "Hide password" : "Show password"}
            onClick={() => setShowPw((v) => !v)}
          >
            {showPw ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </span>
      </label>
      {join && (
        <div
          className="ageGate"
          role="radiogroup"
          aria-labelledby="ageGateAsk"
        >
          <span className="ageAsk" id="ageGateAsk">
            Are you 18 or older?
          </span>
          <div className="ageChoices">
            <label
              className={"ageChoice" + (age === "yes" ? " isOn" : "")}
            >
              <input
                type="radio"
                name="age18"
                value="yes"
                checked={age === "yes"}
                onChange={() => {
                  setAge("yes");
                  warn("");
                }}
              />
              <span>Yes, 18+</span>
            </label>
            <label
              className={
                "ageChoice" + (age === "no" ? " isOn isNo" : "")
              }
            >
              <input
                type="radio"
                name="age18"
                value="no"
                checked={age === "no"}
                onChange={() => {
                  setAge("no");
                  warn("");
                }}
              />
              <span>No, under 18</span>
            </label>
          </div>
          {age === "no" && (
            <p className="ageGateNote" role="status">
              You must be 18 or older to create an account.
            </p>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <button disabled={busy || (join && age === "no")} className="primary">
        {busy ? "Please wait…" : join ? "Create account" : "Log in"}
      </button>
    </form>
  );
}
