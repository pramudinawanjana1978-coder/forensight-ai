import { useEffect, useState } from "react";
import { apiFetch } from "./api";
import { Brand, ThemeToggle } from "./ui";
import { ArrowRight, Eye, EyeOff, Fingerprint, Link2, ScanLine } from "lucide-react";
import "./sign-in.css";

export default function SignIn({ children }) {
  const [user, setUser] = useState(undefined);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const endSession = () => {
      setUser(null);
      setMessage("Your session expired. Sign in again.");
    };
    window.addEventListener("forensight-session-ended", endSession);
    apiFetch("/api/auth/me", { signal: controller.signal })
      .then(async response => setUser(response.ok ? await response.json() : null))
      .catch(error => {
        if (error.name !== "AbortError") {
          setMessage("Unable to connect to the server");
          setUser(null);
        }
      });
    return () => {
      controller.abort();
      window.removeEventListener("forensight-session-ended", endSession);
    };
  }, []);

  async function login(event) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const fields = new FormData(event.currentTarget);
    try {
      const response = await apiFetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(fields)),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      setUser(data);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    try {
      const response = await apiFetch("/api/auth/logout", { method: "POST" });
      if (!response.ok && response.status !== 401) throw new Error("Sign-out failed");
      setUser(null);
      setMessage("");
    } catch (error) {
      setMessage(error.message);
    }
  }

  if (user === undefined) return <p role="status" className="p-8">Checking session…</p>;
  if (user) return children(user, logout, message);
  return (
    <main className="auth-entry">
      <div className="auth-entry__theme"><ThemeToggle /></div>
      <div className="auth-entry__layout">
        <div className="auth-entry__frame">
          <form onSubmit={login} className="auth-entry__form" aria-labelledby="sign-in-heading" aria-busy={busy}>
            <header>
              <div className="auth-entry__mobile-brand"><Brand /></div>
              <h1 id="sign-in-heading">Welcome back.</h1>
              <p>Sign in to your investigation workspace.</p>
            </header>
            <div className="auth-entry__fields">
              <label>Email address
                <input name="email" type="email" autoComplete="username" required />
              </label>
              <div>
                <label htmlFor="login-password">Password</label>
                <div className="auth-entry__password">
                  <input id="login-password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required />
                  <button type="button" className="auth-entry__visibility" onClick={() => setShowPassword(value => !value)}
                    aria-controls="login-password" aria-label={showPassword ? "Hide password" : "Show password"}
                    title={showPassword ? "Hide password" : "Show password"}>
                    {showPassword ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
                  </button>
                </div>
              </div>
            </div>
            {message && <p className="auth-entry__error" role="alert">{message}</p>}
            <button className="auth-entry__submit" disabled={busy}>
              {busy ? "Signing in…" : "Sign in"}<ArrowRight size={19} aria-hidden="true" />
            </button>
          </form>
        </div>
        <section className="auth-entry__brand" aria-labelledby="auth-platform-heading">
          <div className="auth-entry__desktop-brand"><Brand /></div>
          <div>
            <h2 id="auth-platform-heading">Investigate. Verify. Preserve.</h2>
            <p>Digital evidence and forensic intelligence.</p>
          </div>
          <img className="auth-entry__illustration" src="/login-evidence.svg" alt="" width="520" height="270" />
          <ul className="auth-entry__capabilities">
            <li><Fingerprint size={16} aria-hidden="true" />SHA-256</li>
            <li><Link2 size={16} aria-hidden="true" />Chain of Custody</li>
            <li><ScanLine size={16} aria-hidden="true" />Machine Learning Analysis</li>
          </ul>
        </section>
      </div>
    </main>
  );
}
