// Free-plan protection for the contact form. EmailJS only lets paid plans
// restrict origins, so the form defends itself: a hidden honeypot field, a
// minimum fill time, a cooldown between sends and a daily cap per browser.
// None of this stops a determined attacker (the EmailJS public key is public
// by design) but it blocks form-filling bots and accidental double sends.
const KEY = "contact_sends";
const COOLDOWN_MS = 60_000;
const DAILY_MAX = 5;
const MIN_FILL_MS = 3_000;
const DAY_MS = 86_400_000;

const read = () => {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(list) ? list.filter((t) => Date.now() - t < DAY_MS) : [];
  } catch {
    return [];
  }
};

/** Returns null when the send may go ahead, else a short reason shown to the visitor. */
export function checkSend({ honeypot, openedAt }) {
  if (honeypot) return "blocked"; // bots fill hidden fields
  if (Date.now() - openedAt < MIN_FILL_MS) return "Please take a moment to write your message, then send again.";
  const sends = read();
  const last = sends[sends.length - 1];
  if (last && Date.now() - last < COOLDOWN_MS) return "You just sent a message. Please wait a minute before sending another.";
  if (sends.length >= DAILY_MAX) return "Daily message limit reached. Please reach out on LinkedIn instead.";
  return null;
}

export function recordSend() {
  try {
    localStorage.setItem(KEY, JSON.stringify([...read(), Date.now()]));
  } catch {
    /* storage unavailable: skip */
  }
}
