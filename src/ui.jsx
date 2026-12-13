import { useEffect, useState } from "react";
import { Check, Copy, Moon, Sun } from "lucide-react";

export function Brand() {
  return <span className="brand" aria-label="ForenSight AI">
    <img className="brand-mark" src="/favicon.svg" alt="" width="32" height="32" />
    <span className="brand-wordmark">ForenSight <small>AI</small></span>
  </span>;
}

export function ThemeToggle() {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem("forensight-theme") === "dark" || document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    } catch { return "light"; }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("forensight-theme", theme); } catch { /* Storage can be disabled. */ }
  }, [theme]);
  const Icon = theme === "dark" ? Sun : Moon;
  const label = theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
  return <button type="button" className="icon-button" title={label} aria-label={label}
    onClick={() => setTheme(value => value === "dark" ? "light" : "dark")}><Icon size={17} aria-hidden="true" /></button>;
}

export function PageHeading({ title, description, action }) {
  return <header className="page-heading"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{action}</header>;
}

export function Status({ children, tone = "neutral" }) {
  return <span className="status-pill" data-tone={tone}>{children}</span>;
}

export function HashValue({ value }) {
  const [message, setMessage] = useState("");
  return <div className="hash-field">
    <code>{value}</code>
    <button type="button" className="icon-button" title="Copy SHA-256 hash" aria-label="Copy SHA-256 hash" onClick={async () => {
      try { await navigator.clipboard.writeText(value); setMessage("Copied"); }
      catch { setMessage("Copy unavailable. Select the hash to copy it."); }
    }}>{message === "Copied" ? <Check size={16} /> : <Copy size={16} />}</button>
    {message && <span className={message === "Copied" ? "hash-copied" : "hash-feedback"} role="status">{message}</span>}
  </div>;
}
