/* The test server. It shows a built site at /webgoat-in-browser/ and, beside it at the same
   address, the published lab sites of the same account (their files are fetched once and kept in
   memory). The lab machines of one web address share a network, and the tests need a second machine.

   import { serve } from "./serve.mjs";  const { base, close } = await serve(SITE_FOLDER);
   run alone: node tools/serve.mjs SITE_FOLDER [PORT] */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";

const PREFIX = "/webgoat-in-browser/", LIVE = process.env.LAB_LIVE_SITE || "https://cuny-devharsh.github.io";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json", ".svg": "image/svg+xml" };

export async function serve(site, port = 0) {
    const root = path.resolve(site), kept = new Map();
    const live = (url) => {
        if (!kept.has(url)) kept.set(url, new Promise((resolve) => {
            execFile("curl", ["-s", "-L", "-m", "120", "-w", "\n%{http_code} %{content_type}", LIVE + url], { encoding: "buffer", maxBuffer: 1 << 30 }, (error, out) => {
                if (error) { resolve({ code: 502, body: Buffer.from("could not fetch " + url), type: "text/plain" }); return; }
                const cut = out.lastIndexOf(10), tail = out.subarray(cut + 1).toString();
                resolve({ code: Number(tail.slice(0, 3)) || 502, body: out.subarray(0, cut), type: tail.slice(4) || "application/octet-stream" });
            });
        }));
        return kept.get(url);
    };
    const server = http.createServer(async (req, res) => {
        const url = req.url.split("?")[0];
        /* LAB_LOCAL_CTF=FOLDER: a built CTF Terminal from this computer in place of the published one */
        if (process.env.LAB_LOCAL_CTF && url.startsWith("/ctf-terminal/")) {
            const inside = decodeURIComponent(url.slice("/ctf-terminal/".length));
            const local = path.join(path.resolve(process.env.LAB_LOCAL_CTF), inside === "" || inside.endsWith("/") ? inside + "index.html" : inside);
            fs.readFile(local, (error, body) => {
                if (error) { res.writeHead(404).end("not found"); return; }
                res.writeHead(200, { "Content-Type": TYPES[path.extname(local)] || "application/octet-stream", "Content-Length": body.length, "Cache-Control": "no-store" });
                res.end(req.method === "HEAD" ? undefined : body);
            });
            return;
        }
        if (!url.startsWith(PREFIX)) {
            const got = await live(url.endsWith("/") ? url + "index.html" : url);
            res.writeHead(got.code, { "Content-Type": got.type, "Content-Length": got.body.length, "Cache-Control": "no-store" });
            res.end(req.method === "HEAD" ? undefined : got.body);
            return;
        }
        const file = path.join(root, decodeURIComponent(url.slice(PREFIX.length)) || "index.html");
        if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
        fs.stat(file, (error, stat) => {
            if (error || !stat.isFile()) { res.writeHead(404).end("not found"); return; }
            res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Content-Length": stat.size, "Cache-Control": "no-store" });
            if (req.method === "HEAD") res.end(); else fs.createReadStream(file).pipe(res);
        });
    });
    await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    return { origin, base: origin + PREFIX, close: () => server.close() };
}

/** Start a browser. BROWSER=firefox|webkit|msedge chooses another one than Chrome. */
export async function launch() {
    const pw = await import("playwright-core"), which = process.env.BROWSER || "chrome";
    if (which === "firefox" || which === "webkit") return pw[which].launch();
    return pw.chromium.launch({ channel: which === "msedge" ? "msedge" : "chrome", args: ["--no-sandbox"] });
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
    const { base } = await serve(process.argv[2] || "docs", Number(process.argv[3] || 8940));
    console.log(base);
}
