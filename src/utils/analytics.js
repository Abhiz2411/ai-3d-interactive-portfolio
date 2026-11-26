// Google Analytics 4. The Measurement ID is public (it ships in the page), so a
// default is built in; VITE_GA_ID overrides it. The built-in ID reports only
// from this site's own domain, so forks and copies never add to its numbers.
// Nothing is sent from localhost or private-network addresses either. The gtag
// script is injected only after the page is idle.
const OWNER_GA_ID = "G-Z14K8WJ07F";
const OWNER_HOSTS = ["abhijitzende.com", "www.abhijitzende.com"];
const GA_ID = import.meta.env.VITE_GA_ID || OWNER_GA_ID;
const isLocal = () =>
  /^(localhost$|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|.*\.local$)/.test(
    window.location.hostname
  );
const isForeignCopy = () =>
  GA_ID === OWNER_GA_ID && !OWNER_HOSTS.includes(window.location.hostname);
let enabled = false;

function gtag() {
  window.dataLayer.push(arguments);
}

export function initAnalytics() {
  if (!GA_ID || enabled || typeof window === "undefined" || isLocal() || isForeignCopy()) return;
  enabled = true;
  window.dataLayer = window.dataLayer || [];

  const load = () => {
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;
    document.head.appendChild(script);
    gtag("js", new Date());
    gtag("config", GA_ID, { anonymize_ip: true });
    trackScrollDepth();
  };

  const whenIdle = () =>
    "requestIdleCallback" in window
      ? window.requestIdleCallback(load, { timeout: 4000 })
      : setTimeout(load, 2000);

  if (document.readyState === "complete") whenIdle();
  else window.addEventListener("load", whenIdle, { once: true });
}

export function trackEvent(name, params = {}) {
  if (!enabled || !window.dataLayer) return;
  gtag("event", name, params);
}

function trackScrollDepth() {
  const marks = [25, 50, 75, 100];
  const fired = new Set();
  window.addEventListener(
    "scroll",
    () => {
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      if (max <= 0) return;
      const pct = (window.scrollY / max) * 100;
      marks.forEach((m) => {
        if (pct >= m - 1 && !fired.has(m)) {
          fired.add(m);
          trackEvent("scroll_depth", { percent: m });
        }
      });
    },
    { passive: true }
  );
}
