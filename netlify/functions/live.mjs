// /api/live: tells the page whether the CCC YouTube channel is streaming
// right now, and which video to play. Settings and stream times come from
// /live.json (written by build.mjs from Pages CMS). Netlify's CDN caches the
// answer for 60 seconds, and YouTube is only checked inside a stream window.
//
// YouTube shows servers like Netlify's a "confirm you're not a bot" page
// instead of the channel's /live page, so the check uses the official
// YouTube Data API (Netlify env var YOUTUBE_API_KEY). Each check costs 2 of
// the 10,000 free daily quota units. Without a key it falls back to the
// /live page, which only works when YouTube doesn't challenge the server.
// /api/live?debug=1 shows what YouTube returned.

const HEADERS = {
  "content-type": "application/json",
  "cache-control": "public, max-age=0, must-revalidate",
  "netlify-cdn-cache-control": "public, durable, s-maxage=60, stale-while-revalidate=30",
};
const reply = body => new Response(JSON.stringify(body), { headers: HEADERS });

// Accepts any channel link staff paste: /@handle, /c/name, /user/name, /channel/UC...
export function liveUrl(link) {
  const m = String(link || "").match(/youtube\.com\/((?:@|c\/|user\/|channel\/)[\w.-]+)/i);
  return m ? `https://www.youtube.com/${m[1]}/live` : null;
}

// Is it inside a stream window? Weekly times are Central.
export function inWindow(cfg, now = new Date()) {
  const t = now.getTime();
  if ((cfg.windows || []).some(([s, e]) => t >= s && t <= e)) return true;
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(now).reduce((a, x) => (a[x.type] = x.value, a), {});
  const d = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday), m = +p.hour * 60 + +p.minute;
  return (cfg.weekly || []).some(w => w.d === d && m >= w.s && m <= w.e);
}

// YouTube's /live page is the current broadcast's watch page while live.
// Otherwise it is the channel page or an upcoming stream (isLiveNow false).
// YouTube changes its markup and serves servers slightly different HTML than
// browsers, so the video id is read from several places, not just one tag.
export function parse(html) {
  const live = /"isLiveNow"\s*:\s*true/.test(html) || /"isLive"\s*:\s*true/.test(html) && !/"isUpcoming"\s*:\s*true/.test(html);
  const pick = re => (html.match(re) || [])[1];
  const id =
    pick(/<link[^>]+rel="canonical"[^>]+href="https?:\/\/(?:www\.|m\.)?youtube\.com\/watch\?v=([\w-]{11})/) ||
    pick(/<link[^>]+href="https?:\/\/(?:www\.|m\.)?youtube\.com\/watch\?v=([\w-]{11})"[^>]+rel="canonical"/) ||
    pick(/<meta[^>]+property="og:url"[^>]+content="https?:\/\/(?:www\.|m\.)?youtube\.com\/watch\?v=([\w-]{11})/) ||
    pick(/<meta[^>]+itemprop="(?:videoId|identifier)"[^>]+content="([\w-]{11})"/) ||
    pick(/"videoDetails"\s*:\s*\{\s*"videoId"\s*:\s*"([\w-]{11})"/);
  return live && id ? { live: true, id } : { live: false };
}

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const KEY = process.env.YOUTUBE_API_KEY || "";
const yt = async (resource, params) => {
  const r = await fetch(`https://www.googleapis.com/youtube/v3/${resource}?${new URLSearchParams({ ...params, key: KEY })}`, { signal: AbortSignal.timeout(6000) });
  const j = await r.json();
  if (j.error) throw new Error(`${resource}: ${j.error.message}`);
  return j;
};

// Channel id (UC...) from whatever link staff paste. Cached per function instance.
const ids = new Map();
async function channelId(link) {
  const direct = (String(link).match(/\/channel\/(UC[\w-]{22})/) || [])[1];
  if (direct) return direct;
  if (ids.has(link)) return ids.get(link);
  const handle = (String(link).match(/youtube\.com\/@([\w.-]+)/i) || [])[1];
  const user = (String(link).match(/youtube\.com\/(?:c|user)\/([\w.-]+)/i) || [])[1];
  const j = handle ? await yt("channels", { part: "id", forHandle: "@" + handle })
    : await yt("channels", { part: "id", forUsername: user || "" });
  const id = j.items?.[0]?.id;
  if (!id) throw new Error("channel not found");
  ids.set(link, id);
  return id;
}

// Live broadcasts land in the channel's uploads playlist once they start.
// Read the newest few (1 unit), then ask which one is live right now (1 unit).
export function pickLive(videos) {
  const v = (videos.items || []).find(v => v.snippet?.liveBroadcastContent === "live" && !v.liveStreamingDetails?.actualEndTime);
  return v ? v.id : null;
}
async function viaApi(link) {
  const ch = await channelId(link);
  const pl = await yt("playlistItems", { part: "contentDetails", playlistId: "UU" + ch.slice(2), maxResults: "6" });
  const recent = (pl.items || []).map(i => i.contentDetails.videoId).join(",");
  if (!recent) return { live: false };
  const id = pickLive(await yt("videos", { part: "snippet,liveStreamingDetails", id: recent }));
  return id ? { live: true, id } : { live: false };
}

async function viaPage(link) {
  const r = await fetch(liveUrl(link), { headers: { "user-agent": UA, "accept-language": "en-US,en;q=0.9", cookie: "CONSENT=YES+1; SOCS=CAI" }, signal: AbortSignal.timeout(8000) });
  const html = await r.text();
  return { ...parse(html), ...(/confirm you.re not a bot|unusual traffic/i.test(html) ? { blockedByYouTube: true } : {}) };
}

export default async request => {
  const debug = new URL(request.url).searchParams.has("debug");
  const out = body => debug
    ? new Response(JSON.stringify(body), { headers: { "content-type": "application/json", "cache-control": "no-store" } })
    : reply(body);
  try {
    const cfg = await (await fetch(new URL("/live.json", request.url))).json();
    if (!cfg.on || !liveUrl(cfg.channel)) return out({ live: false, reason: "off" });
    if (!inWindow(cfg) && !debug) return out({ live: false, reason: "outside stream times" });
    const r = KEY ? await viaApi(cfg.channel) : await viaPage(cfg.channel);
    return out({ live: !!(r.live && r.id), ...(r.live && r.id ? { id: r.id } : {}), checked: true, ...(debug ? { via: KEY ? "youtube-api" : "page (no YOUTUBE_API_KEY set)", ...r } : {}) });
  } catch (e) {
    return out({ live: false, reason: "error", ...(debug ? { error: String(e && e.message || e) } : {}) });
  }
};

export const config = { path: "/api/live" };
