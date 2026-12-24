// sw.js — Scoped strictly to /Project-Sandbox/, uses cache-busted icon-192.png / icon-512.png
// to prevent icon collision with other repos on k3soft-hard.github.io.

const HUB_CACHE = "project-sandbox-hub-v8";
const ICON_VER = "v=8";

function toTitle(slug) {
  const PLACEHOLDER = "\u0000";
  return slug
    .replace(/\.html?$/i, "")
    .replace(/--/g, PLACEHOLDER)
    .replace(/[-_]+/g, " ")
    .replace(new RegExp(PLACEHOLDER, "g"), "-")
    .trim()
    .replace(/(^|[\s-])([a-z])/g, (_, sep, ch) => sep + ch.toUpperCase());
}

function getProjectName(pathname, scopePath) {
  const rel = pathname.startsWith(scopePath)
    ? pathname.slice(scopePath.length)
    : pathname.replace(/^\/+/, "");

  const clean = rel.replace(/^\/+|\/+$/g, "");
  if (!clean || /^index\.html?$/i.test(clean)) return "Project Sandbox";

  const parts = clean.split("/");
  if (parts.length === 2 && /^index\.html?$/i.test(parts[1])) {
    return toTitle(parts[0]);
  }
  return toTitle(parts[0]);
}

function buildToolManifest(name, startUrl, scopeUrl) {
  return {
    id: startUrl,
    name,
    short_name: name.length > 12 ? name.slice(0, 12).trim() : name,
    start_url: startUrl,
    scope: startUrl,
    display: "standalone",
    background_color": "#000000",
    theme_color: "#000000",
    icons: [
      {
        src: new URL(`icon-192.png?${ICON_VER}`, scopeUrl).href,
        sizes: "192x192",
        type: "image/png",
        purpose: "any"
      },
      {
        src: new URL(`icon-512.png?${ICON_VER}`, scopeUrl).href,
        sizes: "512x512",
        type: "image/png",
        purpose: "any"
      }
    ]
  };
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(HUB_CACHE).then((cache) =>
      cache.addAll([
        "./",
        "./index.html",
        "./manifest.webmanifest",
        `./icon-192.png?${ICON_VER}`,
        `./icon-512.png?${ICON_VER}`
      ]).catch(() => {})
    )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith("project-sandbox-hub-") && k !== HUB_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const scopeUrl = new URL(self.registration.scope);
  const scopePath = scopeUrl.pathname;

  // 1. Ignore requests outside /Project-Sandbox/ so we never interfere with other repos
  if (!url.pathname.startsWith(scopePath)) return;

  // 2. Never intercept static hub manifest or icon files
  if (
    url.pathname.endsWith("/manifest.webmanifest") ||
    url.pathname.endsWith("/icon-192.png") ||
    url.pathname.endsWith("/icon-512.png")
  ) {
    return;
  }

  // 3. Serve dynamically generated manifest for individual tools
  if (url.pathname.endsWith("/__sandbox_manifest__.webmanifest")) {
    const targetPath = url.searchParams.get("target") || scopePath;
    const name = url.searchParams.get("name") || getProjectName(targetPath, scopePath);
    const startUrl = new URL(targetPath, url.origin).href;
    const manifest = buildToolManifest(name, startUrl, scopeUrl.href);

    event.respondWith(
      new Response(JSON.stringify(manifest, null, 2), {
        headers: {
          "Content-Type": "application/manifest+json; charset=utf-8",
          "Cache-Control": "no-store"
        }
      })
    );
    return;
  }

  // 4. Only intercept HTML navigations
  const accept = req.headers.get("accept") || "";
  const isHtmlNav =
    req.mode === "navigate" ||
    accept.includes("text/html") ||
    /\.html?$/i.test(url.pathname);

  if (!isHtmlNav) return;

  // Leave the main hub page clean (uses static manifest.webmanifest)
  const isRootHub =
    url.pathname === scopePath ||
    url.pathname === `${scopePath}index.html` ||
    url.pathname === scopePath.replace(/\/$/, "");

  if (isRootHub) {
    event.respondWith(
      fetch(req).catch(() => caches.match("./index.html"))
    );
    return;
  }

  // 5. Inject icon-192.png + unique per-tool manifest into each tool
  event.respondWith(
    (async () => {
      try {
        const res = await fetch(req);
        const contentType = res.headers.get("content-type") || "";
        if (!contentType.includes("text/html")) return res;

        const html = await res.text();
        if (/rel=["']manifest["']/i.test(html)) {
          return new Response(html, {
            status: res.status,
            statusText: res.statusText,
            headers: res.headers
          });
        }

        const iconHref = `${scopePath}icon-192.png?${ICON_VER}`;
        const name = getProjectName(url.pathname, scopePath);
        const manifestHref = `${scopePath}__sandbox_manifest__.webmanifest?target=${encodeURIComponent(url.pathname)}&name=${encodeURIComponent(name)}`;
        const tag = [
          `<link rel="icon" href="${iconHref}" sizes="192x192" type="image/png" />`,
          `<link rel="apple-touch-icon" href="${iconHref}" />`,
          `<link rel="manifest" href="${manifestHref}" />`,
          `<meta name="apple-mobile-web-app-title" content="${name}" />`,
          `<meta name="theme-color" content="#000000" />`
        ].join("\n");

        const injected = /<\/head>/i.test(html)
          ? html.replace(/<\/head>/i, `${tag}\n</head>`)
          : `${tag}\n${html}`;

        const newHeaders = new Headers(res.headers);
        newHeaders.delete("content-length");

        return new Response(injected, {
          status: res.status,
          statusText: res.statusText,
          headers: newHeaders
        });
      } catch (err) {
        return new Response(`Offline or failed to load tool: ${err.message}`, {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" }
        });
      }
    })()
  );
});
