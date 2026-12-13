import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { config as load } from "dotenv";
import { DemoApi, demoConfig, RequestError } from "./demo-api.js";
import { hasBundledBlueprint } from "./abi.js";

load({ path: [".env.local", ".env", "../.env"], override: false });
const api = new DemoApi(demoConfig(process.env), hasBundledBlueprint());
const root = resolve(process.argv[2] ?? "dist");
const staticFiles: Record<string, string> = {
  "/": "index.html", "/app.js": "app.js", "/styles.css": "styles.css",
};
const types: Record<string, string> = {
  "index.html": "text/html; charset=utf-8", "app.js": "text/javascript; charset=utf-8", "styles.css": "text/css; charset=utf-8",
};
const port = Number(process.env.FRONTEND_PORT || 4173);
const server = createServer(async (req, res) => {
  const json = (status: number, value: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(value, (_name, item) => typeof item === "bigint" ? item.toString() : item));
  };
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (req.headers.host && !/^(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(req.headers.host)) {
      throw new RequestError("This demo is served on loopback.", 403);
    }
    if (req.method === "GET" && Object.hasOwn(staticFiles, url.pathname)) {
      const file = staticFiles[url.pathname];
      const body = await readFile(resolve(root, file));
      res.writeHead(200, { "Content-Type": types[file] });
      res.end(body);
      return;
    }
    if (req.method === "GET") {
      if (url.pathname === "/api/status") return json(200, api.status());
      if (url.pathname === "/api/catalog") return json(200, await api.catalog());
      if (url.pathname.startsWith("/api/tx/")) return json(200, await api.transaction(url.pathname.slice(8)));
    }
    if (req.method === "POST" && ["/api/portfolio", "/api/draft", "/api/submit"].includes(url.pathname)) {
      if (!req.headers["content-type"]?.startsWith("application/json")) throw new RequestError("Send JSON.", 415);
      if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) throw new RequestError("Invalid origin.", 403);
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 600_000) throw new RequestError("Request is too large.", 413);
        chunks.push(chunk);
      }
      let body: unknown;
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
      catch { throw new RequestError("Invalid JSON."); }
      switch (url.pathname) {
        case "/api/portfolio": return json(200, await api.portfolio(body));
        case "/api/draft": return json(200, await api.prepare(body));
        case "/api/submit": return json(200, await api.submit(body));
      }
    }
    json(404, { error: "Page not found." });
  } catch (error) {
    if (error instanceof RequestError) json(error.status, { error: error.message });
    else json(503, { error: "The configured testnet service is unavailable." });
  }
});
server.listen(port, "127.0.0.1", () => console.log(`RIVERSEAT demo at http://127.0.0.1:${port}`));
