// Recognises Bilibili and YouTube links before they are sent to the server.

const YOUTUBE_HOST_RE = /^(youtu\.be|((www|m|music)\.)?youtube\.com)$/i;
const BILIBILI_HOST_RE = /^((www|m)\.)?bilibili\.com$/i;
const BILIBILI_SHORT_HOST_RE = /^b23\.tv$/i;

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

export function isYouTubeUrl(raw) {
  return YOUTUBE_HOST_RE.test(hostOf(extractVideoUrl(raw)));
}

// Picks the link out of share text such as "[Title-bilibili] https://b23.tv/xxxx". Mirrors the server.
export function extractVideoUrl(raw) {
  const urls = (raw.match(/https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/gi) || [])
    .map((url) => url.replace(/[.,;:!?'()[\]]+$/, ""));
  const supported = urls.find((url) =>
    [YOUTUBE_HOST_RE, BILIBILI_HOST_RE, BILIBILI_SHORT_HOST_RE].some((re) => re.test(hostOf(url)))
  );
  return supported || urls[0] || raw.trim();
}

export function validateUrlClient(raw) {
  let parsed;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return "Enter a valid Bilibili or YouTube video URL.";
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return "URL must start with https://";
  }
  if (parsed.port) {
    return "URL must not include a custom port.";
  }
  if (isYouTubeUrl(raw)) {
    const id = parsed.hostname.toLowerCase() === "youtu.be"
      ? parsed.pathname.replace(/^\/+|\/+$/g, "")
      : /^\/watch\/?$/.test(parsed.pathname)
        ? parsed.searchParams.get("v") || ""
        : (parsed.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)\/?$/) || [])[1] || "";
    return /^[0-9A-Za-z_-]{11}$/.test(id)
      ? null
      : "YouTube URL must link to a single video (watch?v=…, youtu.be/…, /shorts/… or /live/…).";
  }
  if (BILIBILI_SHORT_HOST_RE.test(parsed.hostname)) {
    return null; // the server opens the short link
  }
  if (!BILIBILI_HOST_RE.test(parsed.hostname)) {
    return "Only Bilibili (including b23.tv) and YouTube video URLs are supported.";
  }
  if (!/^\/video\/(BV[0-9A-Za-z]+|av\d+)\/?$/.test(parsed.pathname)) {
    return "URL path must be /video/BV... or /video/av...";
  }
  const p = parsed.searchParams.get("p");
  if (p !== null && p.trim() !== "" && (!/^\d+$/.test(p.trim()) || Number(p) < 1)) {
    return "Query parameter p must be a positive integer.";
  }
  return null;
}
