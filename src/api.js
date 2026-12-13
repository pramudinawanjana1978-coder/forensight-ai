export async function apiFetch(path, options) {
  const origin = import.meta.env.VITE_API_ORIGIN ?? (import.meta.env.DEV ? "http://localhost:5000" : "");
  const response = await fetch(origin + path, { ...options, credentials: "include" });
  if (response.status === 401 && !path.startsWith("/api/auth/")) {
    window.dispatchEvent(new Event("forensight-session-ended"));
  }
  return response;
}
