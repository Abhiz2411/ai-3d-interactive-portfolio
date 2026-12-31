// Sentry error reporting. Off unless VITE_SENTRY_DSN is set at build time, and
// the SDK is fetched as its own chunk after the page is idle, so it never
// delays first paint. Only reports from this site's own domain, never from
// localhost or forks. No session replay and no personal data: IP addresses and
// cookies are not attached.
const OWNER_HOSTS = ["abhijitzende.com", "www.abhijitzende.com"];
const DSN = import.meta.env.VITE_SENTRY_DSN;

export function initMonitoring() {
  if (!DSN || typeof window === "undefined") return;
  const host = window.location.hostname;
  if (!OWNER_HOSTS.includes(host) && !import.meta.env.VITE_SENTRY_ANY_HOST) return;

  const load = async () => {
    const Sentry = await import("@sentry/react");
    Sentry.init({
      dsn: DSN,
      environment: "production",
      sendDefaultPii: false,
      tracesSampleRate: 0,
      // Browser-extension and third-party script noise is not actionable.
      ignoreErrors: ["ResizeObserver loop", "Non-Error promise rejection captured"],
      denyUrls: [/extensions\//i, /^chrome:\/\//i, /^moz-extension:\/\//i],
    });
  };
  const idle = () => ("requestIdleCallback" in window ? window.requestIdleCallback(load, { timeout: 5000 }) : setTimeout(load, 3000));
  if (document.readyState === "complete") idle();
  else window.addEventListener("load", idle, { once: true });
}
