// sw.js — Dynamically serves Web App Manifests and injects icon.jpg + manifest
// into every tool inside Project Sandbox (and for Project Sandbox itself).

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

function buildManifest(name, startUrl, scopeUrl) {
  const iconUrl = new URL("icon.jpg", scopeUrl).href;

  return {
    name,
    short_name: name.length > 12 ? name.slice(0, 12).trim() : name,
    start_url: startUrl,
    scope: scopeUrl,
    display: "standalone",
    background_color: "#000000",
    theme_color: "#000000",
    icons: [
      {
        src: iconUrl,
        sizes: "512x512",
        type: "image/jpeg",
        purpose: "any"
      },
      {
        src: iconUrl,
        sizes: "192x192",
        type: "image/jpeg",
        purpose: "any"
      }
    ]
  };
}

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const scopeUrl = new URL(self.registration.scope);
  const scopePath = scopeUrl.pathname;

  // 1. Serve dynamically generated manifest.webmanifest for Project Sandbox & every tool
  if (url.pathname.endsWith("/__sandbox_manifest__.webmanifest")) {
    const targetPath = url.searchParams.get("target") || scopePath;
    const name = url.searchParams.get("name") || getProjectName(targetPath, scopePath);
    const startUrl = new URL(targetPath, url.origin).href;
    const manifest = buildManifest(name, startUrl, scopeUrl.href);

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

  // 2. Intercept HTML page navigations and inject icon + dynamic manifest
  const accept = req.headers.get("accept") || "";
  const isHtmlNav =
    req.mode === "navigate" ||
    accept.includes("text/html") ||
    /\.html?$/i.test(url.pathname);

  if (!isHtmlNav) return;

  event.respondWith(
    (async () => {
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

      const iconHref = `${scopePath}icon.jpg`;
      const name = getProjectName(url.pathname, scopePath);
      const manifestHref = `${scopePath}__sandbox_manifest__.webmanifest?target=${encodeURIComponent(url.pathname)}&name=${encodeURIComponent(name)}`;
      const tag = [
        `<link rel="icon" href="${iconHref}" type="image/jpeg" />`,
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
    })()
  );
});
