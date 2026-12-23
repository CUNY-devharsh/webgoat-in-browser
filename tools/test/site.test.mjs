/* Tests of the built site in a real browser.

   The site is served at one local address together with the published CTF Terminal of
   the same account, because the lab machines of one web address share a network.

   1. The CTF Terminal takes machine number 1. The WebGoat page then starts from its
      saved moment as machine 2 and must take the address 10.0.0.2.
   2. The terminal of the page works, and the clock of the machine is set to now.
   3. The CTF Terminal pings the machine.
   4. The lab browser (a page of the CTF Terminal site) opens WebGoat: its sign-in page
      with its style sheets, the page for a new user, the answer of WebGoat to a sign-in
      with a name that does not exist, and the sign-in page of WebWolf on port 9090.
      The test registers no user.
   5. Start over.

   Run: node tools/test/site.test.mjs SITE_FOLDER
   or:  node tools/test/site.test.mjs https://cuny-devharsh.github.io/webgoat-in-browser/
   BROWSER=firefox|webkit|msedge runs it in another browser.
   LAB_LOCAL_CTF=FOLDER takes the CTF Terminal from a folder of this computer, for a change that is not published yet. */
import { serve, launch } from "../serve.mjs";

const site = process.argv[2];
if (!site) { console.error("usage: node tools/test/site.test.mjs SITE_FOLDER, or the web address of the published site"); process.exit(2); }
const { origin, base, close } = /^https?:/.test(site) ? { origin: new URL(site).origin, base: site.endsWith("/") ? site : site + "/", close() {} } : await serve(site);
const browser = await launch();
const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
const t0 = Date.now(), at = () => `${String(Math.round((Date.now() - t0) / 1000)).padStart(4)} s`;
let passed = 0, failed = 0;
const check = (name, ok, detail = "") => { console.log(`${at()}  ${ok ? "ok  " : "FAIL"} ${name}${!ok && detail ? "\n        " + String(detail).replace(/\s+/g, " ").slice(0, 400) : ""}`); if (ok) passed++; else failed++; };
const note = (text) => console.log(`${at()}       ${text}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];

/* 1 */
const ctf = await context.newPage();
await ctf.goto(origin + "/ctf-terminal/");
await ctf.waitForFunction(() => window.ctf && window.ctf.ready, null, { timeout: 120000 });
const run = (line) => ctf.evaluate((s) => window.ctf.run(s, ""), line);
let r = await run("ip -br a | tail -1");
check("the CTF Terminal has machine number 1", /10\.0\.0\.1\/24/.test(r.out), r.out + r.err);

const shop = await context.newPage();
shop.on("pageerror", (e) => problems.push(String(e).slice(0, 200)));
let started = Date.now();
await shop.goto(base);
await shop.waitForFunction(() => window.labMachine && window.labMachine.isRunning(), null, { timeout: 300000, polling: 500 });
check("the machine runs from its saved moment", true);
note(`it ran ${Math.round((Date.now() - started) / 100) / 10} s after the page was opened`);
const network = async (seconds) => { const end = Date.now() + seconds * 1000; let n; while (Date.now() < end) { n = await shop.evaluate(() => window.labMachine.network()); if (n.state !== "waiting") break; await sleep(500); } return n; };
let n = await network(180);
check("it is machine 2 and has the address 10.0.0.2", n.state === "ready" && n.address === "10.0.0.2", JSON.stringify(n));
note(`it was on the network ${Math.round((Date.now() - started) / 100) / 10} s after the page was opened`);
check("the page names the address of WebGoat", (await shop.textContent("#net")).includes("http://10.0.0.2:8080/WebGoat/login") && (await shop.textContent("#status-text")).includes("10.0.0.2"), await shop.textContent("#net"));
check("the button for the lab browser is ready", !(await shop.isDisabled("#btn-web")) && (await shop.getAttribute("#web-link", "href")) === "/ctf-terminal/web/#10.0.0.2:8080/WebGoat/login", await shop.getAttribute("#web-link", "href"));
check("the page fits a narrow window", await shop.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

/* 2 */
const termText = () => shop.evaluate(() => { const b = window.labMachine.terminal().buffer.active, out = []; for (let i = 0; i < b.length; i++) { const line = b.getLine(i); if (!line) continue; const s = line.translateToString(true); if (line.isWrapped && out.length) out[out.length - 1] += s; else out.push(s); } return out.join("\n"); });
await shop.evaluate(() => window.labMachine.type("lab-info; echo E''ND\n"));
{ const end = Date.now() + 120000; let text = ""; while (Date.now() < end) { text = await termText(); if (/^END$/m.test(text)) break; await sleep(500); }
  check("the terminal works: lab-info names WebGoat, its service and its address", /OWASP WebGoat 2023\.8 on Java 17/.test(text) && /webgoat\.service is active/.test(text) && /http:\/\/10\.0\.0\.2:8080\/WebGoat/.test(text), text.slice(-400)); }
const clock = await shop.evaluate(() => window.labMachine.control("date +%s")).then((x) => Number(x.out)).catch(() => 0);
check("the clock of the machine was set to now", Math.abs(clock - Date.now() / 1000) < 120, `${Math.round(clock - Date.now() / 1000)} s off`);

/* 3 */
r = await run("ping -c 2 10.0.0.2");
check("the CTF Terminal pings the machine", /2 packets transmitted, 2 received/.test(r.out), r.out + r.err);

/* 4 */
const shell = await context.newPage();
await shell.addInitScript(() => { if (window === window.top) { window.ownErrors = []; addEventListener("error", (e) => window.ownErrors.push(String(e.message))); addEventListener("unhandledrejection", (e) => window.ownErrors.push(String(e.reason))); } });
started = Date.now();
await shell.goto(origin + "/ctf-terminal/web/#10.0.0.2:8080/WebGoat/login");
const hasLabBrowser = await shell.waitForFunction(() => window.labBrowser && window.labBrowser.started, null, { timeout: 30000 }).then(() => true, () => false);
check("the lab browser of the CTF Terminal site is there", hasLabBrowser, "the published CTF Terminal has no lab browser yet: publish ctf-terminal first, or set LAB_LOCAL_CTF");
if (hasLabBrowser) {
    await shell.evaluate(() => window.labBrowser.started);
    const view = () => shell.frames().find((f) => f.parentFrame() === shell.mainFrame());
    const body = () => view().evaluate(() => document.body.innerText).catch(() => "");
    const waitText = async (re, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (re.test(await body())) return true; await sleep(700); } return false; };
    let ok = await waitText(/Username/i, 600000);
    check("the lab browser shows the sign-in page of WebGoat", ok && /Sign in|Password/i.test(await body()), (await body()).slice(0, 200));
    note(`the sign-in page was there after ${Math.round((Date.now() - started) / 1000)} s`);
    check("it lists the machine as WebGoat with a button for it", /Machine 2, WebGoat \(10\.0\.0\.2\)WebGoat/.test(await shell.textContent("#machines")), await shell.textContent("#machines"));
    let styled = 0;
    for (let i = 0; i < 90 && !styled; i++) { styled = await view().evaluate(() => [...document.styleSheets].filter((s) => { try { return s.cssRules.length > 0; } catch (e) { return false; } }).length).catch(() => 0); if (!styled) await sleep(1000); }
    check("style sheets of WebGoat loaded", styled > 0, `${styled} style sheets with rules`);
    /* the page for a new user opens; the test registers nobody */
    let t1 = Date.now();
    await view().locator('a[href*="registration"]').first().click({ timeout: 30000 }).catch(() => {});
    ok = await waitText(/Confirm password|Terms of use/i, 600000);
    check("the page for a new user opens", ok, (await body()).slice(0, 200));
    note(`it took ${Math.round((Date.now() - t1) / 1000)} s`);
    /* WebGoat answers a sign-in with a name that does not exist: it shows its sign-in page again, with its error */
    await shell.fill("#address", "10.0.0.2:8080/WebGoat/login"); await shell.click("#btn-go");
    /* the page for a new user has a field with the same name: wait for the sign-in page itself */
    for (let i = 0; i < 300 && !(view() && /\/WebGoat\/login$/.test(view().url()) && /Sign in/i.test(await body())); i++) await sleep(1000);
    await view().fill('input[name="username"]', "nobody-here").catch(() => {}); await view().fill('input[name="password"]', "not-a-password").catch(() => {});
    t1 = Date.now();
    await view().locator('button[type="submit"]').first().click({ timeout: 30000 }).catch(() => {});
    ok = await waitText(/Invalid username and password/i, 600000);
    check("WebGoat refuses a sign-in with a name that does not exist, with its own message", ok && /\/WebGoat\/login\?error$/.test(view().url()), (await body()).slice(0, 200));
    note(`the answer came after ${Math.round((Date.now() - t1) / 1000)} s`);
    /* WebWolf, the second application of the same program, on its own port */
    await shell.fill("#address", "10.0.0.2:9090/WebWolf/login"); await shell.click("#btn-go");
    ok = await waitText(/WebWolf/i, 600000);
    check("WebWolf shows its sign-in page on port 9090", ok && /Username|Sign in/i.test(await body()), (await body()).slice(0, 200));
    const counts = await shell.evaluate(() => window.labBrowser.counts);
    check("the requests of the lab browser got answers", counts.failed === 0, JSON.stringify(counts));
    check("the lab browser has no script errors of its own", (await shell.evaluate(() => window.ownErrors)).length === 0, (await shell.evaluate(() => window.ownErrors)).join(" | "));
}
await shell.close();

/* 5 */
started = Date.now();
await shop.bringToFront();
await shop.click("#btn-reset");
await sleep(1500);
await shop.waitForFunction(() => window.labMachine && window.labMachine.isRunning(), null, { timeout: 300000, polling: 500 });
n = await network(180);
check("Start over brings the machine back, on the network again", n.state === "ready" && n.address === "10.0.0.2", JSON.stringify(n));
r = await run("ping -c 2 10.0.0.2");
check("and the CTF Terminal pings it again", /2 packets transmitted, 2 received/.test(r.out), r.out + r.err);
check("no script errors on the page of the machine", problems.length === 0, problems.join(" ; "));

console.log(`\n${passed} passed, ${failed} failed, ${process.env.BROWSER || "chrome"}`);
await browser.close();
close();
process.exit(failed ? 1 : 0);
