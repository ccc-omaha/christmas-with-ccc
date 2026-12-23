// /api/latest-photo: the newest photo in the photo booth gallery, for the
// Photo booth section. The gallery link comes from /booth.json (written by
// build.mjs from Pages CMS). Needs the Netlify env var SMUGMUG_API_KEY (the
// key only, not the secret), and the gallery can't have a password.
// Netlify's CDN caches the answer for 30 seconds, so a busy night doesn't mean
// more SmugMug calls. An empty gallery returns {} and the page shows its sample;
// an error leaves whatever photo is already up.
// /api/latest-photo?debug=1 says what went wrong.

const API = "https://api.smugmug.com";
const HEADERS = {
  "content-type": "application/json",
  "cache-control": "public, max-age=0, must-revalidate",
  "netlify-cdn-cache-control": "public, durable, s-maxage=30, stale-while-revalidate=30",
};
const reply = body => new Response(JSON.stringify(body), { headers: HEADERS });

const get = async (path, params = {}) => {
  const q = new URLSearchParams({ ...params, APIKey: process.env.SMUGMUG_API_KEY });
  const r = await fetch(`${API}${path}?${q}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(7000) });
  if (!r.ok) throw new Error(`SmugMug answered ${r.status} for ${path}`);
  return (await r.json()).Response || {};
};

// The gallery's API address never changes, so it is only looked up once.
const albums = new Map();
async function album(link) {
  if (albums.has(link)) return albums.get(link);
  const u = new URL(link), nick = (u.hostname.match(/^([\w-]+)\.smugmug\.com$/i) || [])[1];
  if (!nick) throw new Error("The gallery link should be a smugmug.com address");
  const res = await get(`/api/v2/user/${nick}!urlpathlookup`, { urlpath: decodeURI(u.pathname).replace(/\/$/, "") });
  const uri = res.Album?.Uri?.split("?")[0];
  if (!uri) throw new Error("No gallery found at that link");
  albums.set(link, uri);
  return uri;
}

// Doesn't trust the gallery's sort order, so staff can sort it any way they like.
export function newest(images) {
  const at = i => Date.parse(i.DateTimeUploaded || i.Date) || 0;
  return images.filter(i => !i.IsVideo && !i.Hidden && !i.Processing)
    .sort((a, b) => at(b) - at(a) || Number(b.UploadKey || 0) - Number(a.UploadKey || 0))[0];
}

// Big enough to look sharp on a retina screen, small enough to load fast.
export function pickSize(d) {
  for (const k of ["ImageSizeXLarge", "ImageSizeLarge", "ImageSizeX2Large", "ImageSizeMedium", "ImageSizeOriginal"]) {
    const s = d?.[k];
    if (s?.Url) return { url: s.Url, width: s.Width, height: s.Height };
  }
  return null;
}

// The newest photo in one gallery, or null if it has none yet.
// Also used by album-cover.mjs.
export async function latest(link) {
  const uri = await album(link), count = 100;
  const first = await get(`${uri}!images`, { start: 1, count });
  const images = [...(first.AlbumImage || [])], total = first.Pages?.Total || images.length;
  const starts = [];
  for (let s = count + 1; s <= Math.min(total, 2000); s += count) starts.push(s);
  for (const p of await Promise.all(starts.map(start => get(`${uri}!images`, { start, count })))) images.push(...(p.AlbumImage || []));
  const img = newest(images);
  if (!img) return null;
  const details = await get(img.Uris?.ImageSizeDetails?.Uri || `/api/v2/image/${img.ImageKey}-0!sizedetails`);
  const size = pickSize(details.ImageSizeDetails);
  if (!size) throw new Error("The photo has no viewable size");
  return { id: img.ImageKey, ...size, total, uploaded: img.DateTimeUploaded };
}

export default async request => {
  const debug = new URL(request.url).searchParams.has("debug");
  try {
    if (!process.env.SMUGMUG_API_KEY) throw new Error("SMUGMUG_API_KEY isn't set in Netlify");
    const cfg = await (await fetch(new URL("/booth.json", request.url))).json();
    if (!cfg.on) throw new Error("Turned off in Pages CMS");
    const photo = await latest(cfg.gallery);
    if (!photo) return reply(debug ? { problem: "The gallery has no photos yet" } : {});
    const { total, uploaded, ...rest } = photo;
    return reply({ ...rest, ...(debug ? { total, uploaded } : {}) });
  } catch (e) {
    return reply({ error: true, ...(debug ? { problem: String(e.message || e) } : {}) });
  }
};

export const config = { path: "/api/latest-photo" };
