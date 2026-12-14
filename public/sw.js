// The app's service worker. A scope has one worker, so this one does both
// offline jobs:
//
// - The app itself. On install it caches every file of the build it came
//   with; BUILD below is written in by vite.config.ts (precacheBuild) and stays
//   empty in dev, where none of this runs. Those files are answered from that
//   cache, and a page load that can't reach the network gets the cached
//   index.html, so the installed app opens offline. Page loads still go to the
//   network first, so a deploy shows on the next load rather than two loads on.
// - The published grader. Its files are served from Cache Storage when they
//   are there, so the grader starts offline. Its scripts are loaded by import(),
//   which only a service worker can answer from a cache. The copies are put
//   there by src/grader/loadGrader.ts (caches named "grader:{language}/v{version}");
//   this never writes to them. grader/index.json is not served from here:
//   loadGrader keeps its own copy of it.
//
// An updated copy of this worker waits (no skipWaiting) until the app's tabs
// are closed rather than taking over an open lesson, and the build it replaces
// stays cached until then; the first one claims the page it was installed from
// so the app and grading work offline straight away.
const BUILD = { version: "dev", files: [] };

const APP_CACHE_PREFIX = "app:";
const APP_CACHE = `${APP_CACHE_PREFIX}${BUILD.version}`;
const shell = new URL("index.html", self.registration.scope).href;
const precached = new Set(BUILD.files.map((path) => new URL(path, self.registration.scope).href));
const AUDIO_CACHE = "audio:recordings";
const COURSE_FILE = /\/course\/([^/]+)\/v(\d+)\/./;
const RECORDING = /\/audio\/[0-9a-f]{16,}\.[a-z0-9]+$/i;

/** The bytes a Range header asks for, as [start, end] inclusive, or null when it can't be answered from `size` bytes. */
function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (match[1] === "" && match[2] === "")) return null;
  let start;
  let end;
  if (match[1] === "") {
    start = Math.max(0, size - Number(match[2]));
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  }
  return start <= end && start < size ? [start, end] : null;
}

/** A cached file, or the part of it `request` asks for. */
async function fromCached(hit, request) {
  const range = request.headers && request.headers.get("Range");
  if (!range) return hit;
  const body = await hit.blob();
  const bounds = parseRange(range, body.size);
  const type = hit.headers.get("Content-Type") || body.type || "application/octet-stream";
  if (!bounds) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${body.size}` } });
  }
  const [start, end] = bounds;
  return new Response(body.slice(start, end + 1, type), {
    status: 206,
    headers: {
      "Content-Type": type,
      "Content-Length": String(end - start + 1),
      "Content-Range": `bytes ${start}-${end}/${body.size}`,
      "Accept-Ranges": "bytes",
    },
  });
}

/** Cache-first from one cache, falling back to the network. */
function cacheFirst(request, cacheName) {
  return caches.match(request.url, { cacheName }).then((hit) => (hit ? fromCached(hit, request) : fetch(request)));
}

self.addEventListener("install", (event) =>
  event.waitUntil(
    caches.open(APP_CACHE).then((cache) => cache.addAll([...precached].map((url) => new Request(url, { cache: "no-cache" })))),
  ),
);

self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith(APP_CACHE_PREFIX) && name !== APP_CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  ),
);

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const { pathname } = new URL(request.url);

  if (request.mode === "navigate") {
    if (!precached.has(shell)) return;
    event.respondWith(fetch(request).catch(() => caches.match(shell, { cacheName: APP_CACHE }).then((hit) => hit ?? Response.error())));
    return;
  }
  if (precached.has(request.url)) {
    event.respondWith(caches.match(request.url, { cacheName: APP_CACHE }).then((hit) => hit ?? fetch(request)));
    return;
  }
  if (RECORDING.test(pathname)) {
    event.respondWith(cacheFirst(request, AUDIO_CACHE));
    return;
  }
  const course = COURSE_FILE.exec(pathname);
  if (course) {
    event.respondWith(cacheFirst(request, `content:${decodeURIComponent(course[1])}/v${course[2]}`));
    return;
  }
  if (!pathname.includes("/grader/") || pathname.endsWith("/grader/index.json")) return;
  event.respondWith(caches.match(request.url).then((hit) => hit ?? fetch(request)));
});
