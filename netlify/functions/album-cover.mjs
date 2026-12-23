// /api/album-cover/photo-booth and /api/album-cover/services: the newest photo
// in that SmugMug album, cropped to the card shape. The two cards on SmugMug's
// Christmas 2026 page use these as their pictures, so they keep up on their own.
// An empty album (or an error) shows the Christmas wordmark instead.
import { latest } from "./latest-photo.mjs";

const FOLDER = "https://cccomaha.smugmug.com/2026/EVENTS/Christmas-2026/";
const ALBUMS = { "photo-booth": "Photobooth-Photos", services: "Service-Photos" };

export default async (request, context) => {
  const name = ALBUMS[context.params.album];
  if (!name) return new Response("Not found", { status: 404 });
  let to = "/assets/album-empty.webp", state = "empty";
  try {
    const photo = await latest(FOLDER + name);
    if (photo) {
      to = `/.netlify/images?${new URLSearchParams({ url: photo.url, w: 880, h: 660, fit: "cover", q: 80 })}`;
      state = "photo";
    }
  } catch { state = "error"; }
  return new Response(null, {
    status: 302,
    headers: {
      location: new URL(to, request.url).href,
      "x-album": state,
      "cache-control": "public, max-age=0, must-revalidate",
      "netlify-cdn-cache-control": "public, durable, s-maxage=30, stale-while-revalidate=30",
    },
  });
};

export const config = { path: "/api/album-cover/:album" };
