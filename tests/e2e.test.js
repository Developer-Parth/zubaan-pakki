const { spawn } = require("child_process"); const http = require("http"); const fs = require("fs");
const path = require("path"); const os = require("os");
const { createServer } = require("../server/app.js");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const get = u => new Promise((res, rej) => http.get(u, r => { let d = ""; r.on("data", c => d += c); r.on("end", () => res(d)); }).on("error", rej));
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log("FAIL " + n, x === undefined ? "" : JSON.stringify(x)); } };
function conn(url) {
  const ws = new WebSocket(url); let id = 0; const pend = {};
  const ready = new Promise(r => ws.onopen = r);
  ws.onmessage = m => { const j = JSON.parse(m.data); if (j.id && pend[j.id]) pend[j.id](j); };
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async e => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception && r.result.exceptionDetails.exception.description)); return r.result.result.value; };
  return { ready, send, ev };
}
(async () => {
  const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "e2e-")), "e.db");
  const srv = createServer({ dbFile }); await new Promise(r => srv.listen(8099, "127.0.0.1", r));
  const chrome = spawn("google-chrome", ["--headless=new", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=9335", "--user-data-dir=/tmp/e2e/prof" + Date.now(), "about:blank"], { stdio: "ignore" });
  await sleep(3000);
  const ver = JSON.parse(await get("http://127.0.0.1:9335/json/version"));
  const br = conn(ver.webSocketDebuggerUrl); await br.ready;
  async function newTab(url, w = 480, h = 800) {
    const ctx = (await br.send("Target.createBrowserContext")).result.browserContextId;   // separate storage = separate "device"
    const t = (await br.send("Target.createTarget", { url: "about:blank", browserContextId: ctx })).result.targetId;
    await sleep(300);
    const list = JSON.parse(await get("http://127.0.0.1:9335/json")); const info = list.find(x => x.id === t);
    const c = conn(info.webSocketDebuggerUrl); await c.ready;
    await c.send("Page.enable"); await c.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await c.send("Page.navigate", { url }); await sleep(1500);
    return c;
  }
  const shot = async (c, name) => {   // full page, including below the fold
    const m = (await c.send("Page.getLayoutMetrics")).result;
    const h = Math.min(Math.ceil(m.cssContentSize.height), 3000);
    const r = await c.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: 480, height: h, scale: 1 } });
    fs.mkdirSync(require("os").tmpdir() + "/zp-e2e", { recursive: true });
    fs.writeFileSync(require("os").tmpdir() + "/zp-e2e/" + name + ".png", Buffer.from(r.result.data, "base64"));
  };
  const ORIGIN = "http://127.0.0.1:8099";

  const broker = await newTab(ORIGIN + "/index.html");
  ok("server mode detected", await broker.ev("appMode") === "server" && /SERVER MODE/.test(await broker.ev("document.getElementById('mode').textContent")));
  // typed input path (works without a mic): fill the box and submit the form
  await broker.ev(`(() => { const b = document.getElementById("typed"); b.value = "Rahul Tex ko 60x60 cambric, das hazaar meter, 108 rupaye per metre"; document.getElementById("typed-form").requestSubmit(); })()`);
  await sleep(300);
  ok("typed deal is heard and parsed like speech", /Rahul Tex/.test(await broker.ev("document.getElementById('heard').textContent")) && await broker.ev("document.getElementById('typed').value") === "");
  for (const a of ["extra hai", "buyer ka", "2 percent", "90 cm", "navy blue", "30 din", "aane wala kal"]) await broker.ev(`handle(${JSON.stringify(a)})`);
  ok("reached review", /पूरी डील सुनिए/.test(await broker.ev("document.getElementById('question-text').textContent")));
  await broker.ev(`handle("हाँ")`); await sleep(1200);
  ok("shared panel shown", await broker.ev("!document.getElementById('shared').hidden"));
  const links = await broker.ev("[...document.querySelectorAll('.link-row')].map(x=>x.textContent)");
  ok("two party links shown", links.length === 2 && links.every(l => l.includes("/party.html#d=") && l.includes("&t=")), links);
  ok("broker approved at once, others waiting", /…\s*Buyer/.test(await broker.ev("document.getElementById('shared-approvals').textContent")));
  await shot(broker, "broker-shared");

  const buyer = await newTab(links[0]); const seller = await newTab(links[1]);
  ok("buyer sees note + role", /Buyer/.test(await buyer.ev("document.getElementById('role').textContent")) && /Rahul Tex/.test(await buyer.ev("document.getElementById('note').textContent")));
  ok("seller role correct", /Seller/.test(await seller.ev("document.getElementById('role').textContent")));
  ok("party page keeps token out of request URL (fragment)", !(await buyer.ev("performance.getEntriesByType('resource').map(r=>r.name).join(' ')")).includes("t="));
  await shot(buyer, "buyer-initial");
  // buyer asks to change the rate
  const amendRate = v => buyer.ev(`(()=>{document.querySelector('#controls details').open=true;document.querySelector('#controls select').value='rate';const i=document.querySelector('#controls input');i.value=${JSON.stringify(v)};[...document.querySelectorAll('#controls button')].find(b=>/बदलाव भेजें/.test(b.textContent)).click();})()`);
  await amendRate("110"); await sleep(1000);
  ok("amend without rate basis is refused with a Hindi message, still version 1", /basis/.test(await buyer.ev("document.getElementById('error').textContent")) && /version 1/.test(await buyer.ev("document.getElementById('role').textContent")));
  await shot(buyer, "buyer-amend-error");
  await amendRate("110 rupaye per metre"); await sleep(1200);
  ok("amended rate keeps the /metre basis", /₹110\/metre/.test(await buyer.ev("document.getElementById('note').textContent")), await buyer.ev("document.getElementById('note').textContent.match(/rate kitna.*/)[0]"));
  ok("buyer sees version 2 with new rate", /version 2/.test(await buyer.ev("document.getElementById('role').textContent")) && /110/.test(await buyer.ev("document.getElementById('note').textContent")));
  await sleep(4500);   // seller and broker pages poll
  ok("seller page picked up version 2", /version 2/.test(await seller.ev("document.getElementById('role').textContent")) && /110/.test(await seller.ev("document.getElementById('note').textContent")));
  ok("broker page picked up version 2, own approval reset", /version 2/.test(await broker.ev("document.getElementById('shared-state').textContent")) && /…\s*ब्रोकर/.test(await broker.ev("document.getElementById('shared-approvals').textContent")));
  await shot(seller, "seller-v2");
  await shot(buyer, "buyer-v2-controls");
  const clickYes = c => c.ev(`[...document.querySelectorAll('#shared-controls button.yes, #controls button.yes')].find(b=>/पक्का/.test(b.textContent)).click()`);
  await clickYes(broker); await sleep(800); await clickYes(buyer); await sleep(800);
  ok("not agreed with seller missing", /इंतज़ार/.test(await seller.ev("document.getElementById('state').textContent")));
  await clickYes(seller); await sleep(1200);
  ok("seller sees agreed", /तीनों राज़ी/.test(await seller.ev("document.getElementById('state').textContent")), await seller.ev("document.getElementById('state').textContent"));
  await sleep(4500);
  ok("broker page shows agreed", /तीनों राज़ी/.test(await broker.ev("document.getElementById('shared-state').textContent")));
  await shot(broker, "broker-agreed");
  // bad link shows an error, not a crash
  const bad = await newTab(ORIGIN + "/party.html#d=" + links[0].split("d=")[1].split("&")[0] + "&t=wrongwrongwrongwrongwrong"); await sleep(800);
  ok("wrong token shows Hindi not-found error", /नहीं मिली/.test(await bad.ev("document.getElementById('error').textContent")));
  // reload of broker keeps tracking the deal
  await broker.send("Page.reload"); await sleep(2500);
  ok("broker reload restores shared deal from server", /तीनों राज़ी/.test(await broker.ev("document.getElementById('shared-state').textContent")));
  await shot(bad, "party-error");
  // Backend down: must NOT silently fall back to simulated approvals.
  await new Promise(r => srv.close(r)); srv.closeAllConnections && srv.closeAllConnections();
  await broker.ev(`handle("Gupta Fabrics se 500 than shirting, rate 62 rupaye")`);
  for (const a of ["inclusive", "seller ka", "koi nahi", "60 cm", "red", "45 din", "30 tarikh"]) await broker.ev(`handle(${JSON.stringify(a)})`);
  await broker.ev(`handle("हाँ")`); await sleep(1200);
  const q = await broker.ev("document.getElementById('question-text').textContent");
  ok("server down: error shown, nothing saved or simulated", /सेव नहीं हो पाया/.test(q) && await broker.ev("localStorage.getItem('zubaan-pakki-v1')") === null, q.slice(0, 120));
  ok("old shared panel is labelled OFFLINE / last known when the server is gone", await broker.ev("!document.getElementById('shared-stale').hidden"));
  ok("banner flips to SERVER नहीं मिला after failed save", /SERVER नहीं मिला/.test(await broker.ev("document.getElementById('mode').textContent")));
  await shot(broker, "broker-server-down");
  await broker.send("Page.reload"); await sleep(2500);
  ok("reload with server down shows SERVER नहीं मिला banner", /SERVER नहीं मिला/.test(await broker.ev("document.getElementById('mode').textContent")));
  await broker.ev(`handle("Gupta Fabrics se 500 than shirting, rate 62 rupaye")`);
  for (const a of ["inclusive", "seller ka", "koi nahi", "60 cm", "red", "45 din", "30 tarikh"]) await broker.ev(`handle(${JSON.stringify(a)})`);
  await broker.ev(`handle("हाँ")`); await sleep(1500);
  ok("down mode refuses to simulate on broker confirm", /Server से जुड़ नहीं पाए/.test(await broker.ev("document.getElementById('question-text').textContent")) && await broker.ev("localStorage.getItem('zubaan-pakki-v1')") === null);
  await sleep(4500);
  ok("buyer page labels its old note OFFLINE once the server is gone", await buyer.ev("!document.getElementById('stale').hidden"));
  await shot(buyer, "buyer-offline");
  const demo = await newTab("file://" + require("path").join(__dirname, "..", "index.html"));
  ok("file:// opens in explicit DEMO MODE", /DEMO MODE/.test(await demo.ev("document.getElementById('mode').textContent")) && await demo.ev("appMode") === "demo");
  await shot(demo, "broker-demo-mode");
  console.log(`${passes} PASS, ${fails} FAIL`);
  chrome.kill(); srv.close(); srv.db.close(); process.exit(fails ? 1 : 0);
})().catch(e => { console.log("ERROR", e); process.exit(1); });
