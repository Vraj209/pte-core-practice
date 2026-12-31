import { useState, type FormEvent } from "react";
import { isAuthError, type AuthHttpError } from "@neon/auth/next";
import { ArrowRight, Eye, EyeSlash, SignOut, UserCircle } from "@phosphor-icons/react";
import { authClient } from "@/lib/auth-client";
import { Modal } from "./common";

export type Entry = "signIn" | "signUp";
type AccountProps = {
  user: { id: string; name: string; email: string } | null;
  initialView?: Entry;
  close: () => void;
  onChange: () => void;
  busy: boolean;
};

const actions = {
  signIn: "Sign in",
  signUp: "Create account",
  request: "Send reset code",
  reset: "Reset password",
  account: "Sign out",
};

type View = Exclude<keyof typeof actions, "account">;

function request(mode: keyof typeof actions, email: string, data: FormData) {
  const password = String(data.get("password") ?? "");
  switch (mode) {
    case "signIn":
      return authClient.signIn.email({ email, password });
    case "signUp":
      return authClient.signUp.email({ name: String(data.get("name")).trim(), email, password });
    case "request":
      return authClient.emailOtp.sendVerificationOtp({ email, type: "forget-password" });
    case "reset":
      return authClient.emailOtp.resetPassword({ email, otp: String(data.get("otp")).trim(), password });
    case "account":
      return authClient.signOut();
  }
}

function errorMessage({ code, status }: { code?: unknown; status: number }) {
  if (status === 429 || code === "TOO_MANY_ATTEMPTS")
    return "Too many attempts. Wait a few minutes and try again.";
  switch (code) {
    case "INVALID_EMAIL":
      return "Enter a valid email address.";
    case "EMAIL_NOT_VERIFIED":
      return "Check your email to verify your account, then sign in.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "This email is already registered. Sign in or reset your password.";
    case "INVALID_EMAIL_OR_PASSWORD":
    case "INVALID_PASSWORD":
    case "USER_NOT_FOUND":
      return "Incorrect email or password. Please try again.";
    case "PASSWORD_TOO_SHORT":
      return "Use at least 8 characters for your password.";
    case "PASSWORD_TOO_LONG":
      return "Please choose a shorter password.";
    case "OTP_EXPIRED":
    case "INVALID_OTP":
      return "This code is invalid or has expired. Check your email or request a new code.";
    default:
      return "We couldn’t complete your request. Please try again.";
  }
}

function Password({ view, pending }: { view: View; pending: boolean }) {
  const [visible, setVisible] = useState(false);
  const creating = view !== "signIn";
  return (
    <div className="account-password">
      <label htmlFor="account-password">{view === "reset" ? "New password" : "Password"}</label>
      <div>
        <input
          className="field"
          id="account-password"
          name="password"
          type={visible ? "text" : "password"}
          autoComplete={creating ? "new-password" : "current-password"}
          readOnly={pending}
          required
          minLength={creating ? 8 : undefined}
          aria-describedby={creating ? "password-hint" : undefined}
        />
        <button
          type="button"
          aria-label={visible ? "Hide password" : "Show password"}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeSlash /> : <Eye />}
        </button>
      </div>
      {creating && (
        <p className="muted" id="password-hint">
          Use at least 8 characters.
        </p>
      )}
    </div>
  );
}

export function AccountDialog({ user, close, onChange, busy, initialView = "signIn" }: AccountProps) {
  const [view, setView] = useState<View>(initialView);
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const mode = user ? "account" : view;
  const title = user ? "Your account" : view === "request" ? "Reset password" : actions[view];

  function go(next: View, notice = "") {
    setError("");
    setMessage(notice);
    setView(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || busy) return;
    const data = new FormData(event.currentTarget);
    if (mode === "signUp" && !String(data.get("name") ?? "").trim()) return setError("Enter your name.");
    setPending(true);
    setError("");
    setMessage("");
    try {
      const { error, data: result } = await request(mode, email, data);
      if (error) setError(errorMessage(error));
      else if (mode === "request") go("reset");
      else if (mode === "reset") go("signIn", "Password updated. Sign in with your new password.");
      else if (mode === "signUp" && result && "token" in result && !result.token)
        go("signIn", "Check your email to verify your account, then sign in.");
      else onChange();
    } catch (cause) {
      // Neon throws HTTP errors with the original account error code in the response body.
      if (isAuthError(cause) && "error" in cause) setError(errorMessage((cause as AuthHttpError).error));
      else setError("We couldn’t reach the account service. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal title={title} close={close}>
      <form className="stack account-form" key={mode} method="post" onSubmit={submit} aria-busy={pending}>
        {user ? (
          <div className="account-details">
            <UserCircle size={38} weight="duotone" />
            <div>
              <strong>{user.name}</strong>
              <p className="muted">{user.email}</p>
            </div>
          </div>
        ) : (
          <>
            {view === "request" && (
              <p className="muted">Enter your account email to receive a one-time reset code.</p>
            )}
            {view === "reset" && (
              <p className="muted">If an account exists for {email}, check your inbox for a reset code.</p>
            )}
            {view === "signUp" && (
              <label>
                Name
                <input className="field" name="name" autoComplete="name" readOnly={pending} required />
              </label>
            )}
            {view === "reset" ? (
              <label>
                Reset code
                <input
                  className="field"
                  name="otp"
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  readOnly={pending}
                  required
                />
              </label>
            ) : (
              <label>
                Email
                <input
                  className="field"
                  name="email"
                  type="email"
                  autoComplete="username"
                  readOnly={pending}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </label>
            )}
            {view !== "request" && <Password view={view} pending={pending} />}
            {view === "signIn" && (
              <button type="button" className="text-btn" disabled={pending} onClick={() => go("request")}>
                Forgot password?
              </button>
            )}
            {view === "reset" && (
              <button type="button" className="text-btn" disabled={pending} onClick={() => go("request")}>
                Request a new code
              </button>
            )}
          </>
        )}
        {error && (
          <p className="account-error" role="alert">
            {error}
          </p>
        )}
        {(message || busy) && (
          <p className="muted" role="status">
            {busy ? "Please wait while your progress saves." : message}
          </p>
        )}
        <button
          type="submit"
          className={(user ? "secondary" : "primary") + " wide"}
          disabled={pending || busy}
        >
          {pending ? "Please wait…" : actions[mode]}
          {user ? <SignOut /> : <ArrowRight />}
        </button>
        {!user && (
          <div className="account-switch muted">
            {view === "signIn" ? "New here?" : view === "signUp" ? "Already registered?" : ""}
            <button
              type="button"
              className="text-btn"
              disabled={pending}
              onClick={() => go(view === "signIn" ? "signUp" : "signIn")}
            >
              {view === "signIn" ? "Create account" : view === "signUp" ? "Sign in" : "Back to sign in"}
            </button>
          </div>
        )}
      </form>
    </Modal>
  );
}
