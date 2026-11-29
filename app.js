// Zubaan Pakki - voice-first pre-deal missing-term check.
// All counterparties are fictional; the final note is a clarity note, NOT a
// legal or evidentiary record. Data stays on the device (localStorage).

const STORE_KEY = "zubaan-pakki-v1";

function loadDeals() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) || []; }
  catch { return []; }
}
function saveDeals(d) { localStorage.setItem(STORE_KEY, JSON.stringify(d)); }

function speak(text, display) {
  replyEl.textContent = display === undefined ? text : display;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = /[\u0900-\u097F]/.test(text) ? "hi-IN" : "en-IN";
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch { /* speech is best-effort */ }
}

// ---- deal state machine ----
// idle -> collecting (asking missing terms; voice only, no yes/no buttons)
//      -> reviewing (broker read-back) -> buyer-confirm -> seller-confirm -> saved
// Broker, buyer and seller each confirm separately; only then is the note saved.
let deal = null;        // { terms: {}, queue: [missing keys], stage }
let currentQuestion = null;

function startDeal(raw) {
  const parsed = parseDeal(raw);
  if (parsed.terms.delivery && deliveryNeedsClarification(parsed.terms.delivery)) {
    delete parsed.terms.delivery;           // unclear day word: ask for an explicit date
    if (!parsed.missing.includes("delivery")) parsed.missing.push("delivery");
  }
  deal = { terms: parsed.terms, queue: parsed.missing.slice(), stage: "collecting", transcript: raw, deliveryDate: null };
  if (parsed.terms.delivery) deal.deliveryDate = resolveDelivery(parsed.terms.delivery);   // frozen at capture
  heardEl.textContent = "“" + raw + "”";
  if (deal.queue.length === 0) {
    beginReview();
  } else {
    askNext();
  }
}

function askNext() {
  currentQuestion = deal.queue[0];
  const label = TERM_LABELS[currentQuestion];
  const q = `एक बात पक्की कर लें - ${label}\n(जवाब बोलिए)`;
  questionEl.textContent = q;
  confirmPanel.hidden = false;
  confirmActions.hidden = true;   // categorical questions: voice answer, no yes/no
  speak(q, "");
}

function answerTerm(raw) {
  if (!currentQuestion) return false;
  const val = parseTermAnswer(currentQuestion, raw);
  if (val == null) return false;
  deal.terms[currentQuestion] = val;
  if (currentQuestion === "delivery") deal.deliveryDate = resolveDelivery(val);   // frozen when accepted
  deal.queue.shift();
  heardEl.textContent = "“" + raw + "”";
  if (deal.queue.length === 0) beginReview();
  else askNext();
  return true;
}

function termDisplay(k) {
  const v = deal.terms[k];
  if (k === "delivery") {
    const resolved = deal && deal.deliveryDate;
    if (resolved) return `${v} (${resolved})`;
    if (deliveryNeedsClarification(v)) return `${v} (तारीख़ पक्की करें)`;
  }
  return v;
}
function termsText() {
  return REQUIRED_TERMS_ORDER().map(k => `${TERM_LABELS[k]}: ${termDisplay(k)}`).join("\n");
}
function REQUIRED_TERMS_ORDER() { return REQUIRED_TERMS.map(t => t.key); }

function beginReview() {
  deal.stage = "reviewing";
  currentQuestion = null;
  const full = "मूल बोली: \"" + deal.transcript + "\"\n\nपूरी डील सुनिए:\n" + termsText();
  questionEl.textContent = full + "\n\nब्रोकर पक्का करे: बोलिए \"हाँ\" या ✓ दबाइए।";
  confirmPanel.hidden = false;
  confirmActions.hidden = false;
  speak("पूरी डील सुनिए। " + REQUIRED_TERMS_ORDER().map(k => `${TERM_LABELS[k]} - ${deal.terms[k]}`).join(". "), "");
}

function agentConfirm() {
  if (appMode === "server") { shareDeal(); return; }
  if (appMode !== "demo") {
    // Never fall back to the on-device simulation silently: it would look like a real multi-user approval.
    questionEl.textContent = "Server से जुड़ नहीं पाए, इसलिए डील सेव या शेयर नहीं हुई।\nइंटरनेट और server देखकर फिर ✓ दबाइए।\n(सिर्फ़ demo के लिए: पेज के पते के अंत में #demo जोड़िए।)";
    checkServer();
    return;
  }
  deal.stage = "buyer-confirm";
  currentQuestion = null;
  const note = "पूरी डील:\n" + termsText();
  questionEl.textContent = note + "\n\nब्रोकर ने पक्का किया। अब यही नोट BUYER को अलग से दिखाएँ - buyer बोले \"हाँ\" या \"change\"।\n(demo: एक ही device पर चल रहा है - buyer/seller की पहचान अलग से verify नहीं होती)";
  confirmPanel.hidden = false;
  confirmActions.hidden = false;
  speak("ब्रोकर ने पक्का किया। अब buyer से सुनवाइए।", "");
}

function buyerConfirm() {
  deal.stage = "seller-confirm";
  currentQuestion = null;
  const note = "पूरी डील:\n" + termsText();
  questionEl.textContent = note + "\n\nब्रोकर और buyer राज़ी। अब यही नोट SELLER को अलग से दिखाएँ - seller बोले \"हाँ\" या \"change\"।\n(demo: एक ही device पर चल रहा है - buyer/seller की पहचान अलग से verify नहीं होती)";
  confirmPanel.hidden = false;
  confirmActions.hidden = false;
  speak("buyer राज़ी। अब seller से सुनवाइए।", "");
}

function confirmDeal() {
  const note = { terms: { ...deal.terms }, transcript: deal.transcript, deliveryResolved: deal.deliveryDate, at: new Date().toISOString() };
  const deals = loadDeals();
  deals.push(note);
  saveDeals(deals);
  deal = null;
  confirmPanel.hidden = true;
  speak("ब्रोकर, buyer और seller - तीनों राज़ी। डील नोट सेव हो गई। यह सिर्फ समझौते का नोट है, कोई कानूनी रिकॉर्ड नहीं।");
  render();
}

function cancelDeal() {
  deal = null;
  confirmPanel.hidden = true;
  speak("ठीक है, यह डील नोट नहीं बनाई गई।");
  render();
}

const AMEND = /change|badal|badlo|बदल/;
const TERM_ALIASES = [
  ["party", ["party", "पार्टी", "naam", "नाम"]],
  ["quantity", ["quantity", "maal", "माल", "metre", "मीटर", "kitna"]],
  ["fabric", ["fabric", "kapda", "कपड़ा", "construction", "cambric"]],
  ["rate", ["rate", "भाव", "दाम", "daam"]],
  ["gst", ["gst", "जीएसटी"]],
  ["freight", ["freight", "transport", "भाड़ा", "bhada"]],
  ["cashDiscount", ["kasar", "कसर", "discount"]],
  ["foldLength", ["fold", "फोल्ड"]],
  ["shade", ["shade", "कलर", "colour", "color", "rang"]],
  ["paymentDays", ["payment", "पैसा", "udhaar", "उधार", "din"]],
  ["delivery", ["delivery", "डिलीवरी", "tarikh", "तारीख"]],
];
function termFromUtterance(raw) {
  const t = raw.toLowerCase();
  for (const [key, words] of TERM_ALIASES) if (words.some(w => t.includes(w))) return key;
  return null;
}
function beginAmend(raw, who) {
  heardEl.textContent = "\"" + raw + "\"";
  const key = termFromUtterance(raw);
  if (key) { askAmend(key); return; }
  deal.stage = "amend-select";
  confirmActions.hidden = true;
  questionEl.textContent = who + " ने change माँगा। कौन सी बात बदलनी है? बोलिए: party, quantity, fabric, rate, GST, freight, kasar, fold, shade, payment, delivery.";
  speak("कौन सी बात बदलनी है?", "");
}
function askAmend(key) {
  deal.stage = "amend-collect";
  currentQuestion = key;
  confirmPanel.hidden = false;
  confirmActions.hidden = true;
  const q = "ठीक है - नया " + TERM_LABELS[key];
  questionEl.textContent = q + "\n(जवाब बोलिए; बदलाव के बाद ब्रोकर, buyer, seller तीनों फिर से पक्का करेंगे)";
  speak(q, "");
}

const YES = /^(हाँ|हां|haan|han|yes|ha|sahi|ठीक|theek|ok|okay|pakka|पक्का|save)(?=$|[\s.!])/i;
const NO = /^(नहीं|nahi|nahin|no|cancel|galat|गलत|mat|मत)(?=$|[\s.!])/i;

function handle(raw) {
  heardEl.textContent = "“" + raw + "”";
  if (deal) {
    if (deal.stage === "reviewing") {
      if (YES.test(raw.trim())) { agentConfirm(); return; }
      if (NO.test(raw.trim())) { cancelDeal(); return; }
      if (AMEND.test(raw.trim())) { beginAmend(raw, "ब्रोकर"); return; }
    }
    if (deal.stage === "buyer-confirm") {
      if (YES.test(raw.trim())) { buyerConfirm(); return; }
      beginAmend(raw, "buyer");
      return;
    }
    if (deal.stage === "seller-confirm") {
      if (YES.test(raw.trim())) { confirmDeal(); return; }
      beginAmend(raw, "seller");
      return;
    }
    if (deal.stage === "amend-select") {
      const key = termFromUtterance(raw);
      if (key) askAmend(key);
      else { questionEl.textContent = "कौन सी बात बदलनी है? बोलिए: party, quantity, fabric, rate, GST, freight, kasar, fold, shade, payment, delivery."; speak("कौन सी बात बदलनी है?", ""); }
      return;
    }
    if (deal.stage === "amend-collect") {
      const val = parseTermAnswer(currentQuestion, raw);
      if (val == null) { speak("समझ नहीं आया। " + TERM_LABELS[currentQuestion], "समझ नहीं आया। " + TERM_LABELS[currentQuestion]); return; }
      deal.terms[currentQuestion] = val;
      if (currentQuestion === "delivery") deal.deliveryDate = resolveDelivery(val);   // only a changed delivery re-resolves
      heardEl.textContent = "\"" + raw + "\"";
      beginReview();   // amendment resets ALL approvals: broker, buyer, seller confirm again
      return;
    }
    if (deal.stage === "collecting") {
      if (answerTerm(raw)) return;
      // fall through: maybe a new deal or unclear answer
    }
  }
  if (/^deal\s*:?\s/i.test(raw) || hasDealShape(raw)) {
    startDeal(raw);
    return;
  }
  speak("डील बोलिए, जैसे: Sharma Textiles ko 10,000 metre suiting, 108 rupaye per metre.");
}

function hasDealShape(raw) {
  const text = raw.toLowerCase();
  return (/\d/.test(text) && /(metre|meter|मीटर|piece|पीस|than|ठान|rupaye|रुपये|rs|₹)/.test(text));
}

// ---- UI ----
const micBtn = document.getElementById("mic");
const statusEl = document.getElementById("status");
const heardEl = document.getElementById("heard");
const replyEl = document.getElementById("reply");
const confirmPanel = document.getElementById("confirm-panel");
const questionEl = document.getElementById("question-text");
const confirmActions = document.querySelector(".confirm-actions");
const confirmYes = document.getElementById("confirm-yes");
const confirmNo = document.getElementById("confirm-no");

confirmYes.addEventListener("click", () => {
  if (!deal) return;
  if (deal.stage === "reviewing") agentConfirm();
  else if (deal.stage === "buyer-confirm") buyerConfirm();
  else if (deal.stage === "seller-confirm") confirmDeal();
});
confirmNo.addEventListener("click", () => { if (deal) cancelDeal(); });

function render() {
  const deals = loadDeals();
  const ul = document.getElementById("deals");
  ul.innerHTML = "";
  document.getElementById("empty").style.display = deals.length ? "none" : "block";
  for (const d of deals.slice(-10)) {
    const li = document.createElement("li");
    const det = document.createElement("details");
    const sum = document.createElement("summary");
    sum.textContent = `${d.terms.party || "Party"} - ${d.terms.quantity || "?"} @ ${d.terms.rate || "?"} (${new Date(d.at).toLocaleString("hi-IN")})`;
    const body = document.createElement("pre");
    body.style.whiteSpace = "pre-wrap";
    const lines = ["मूल बोली: \"" + (d.transcript || "") + "\"", ""];
    for (const t of REQUIRED_TERMS) {
      let v = d.terms[t.key] || "-";
      if (t.key === "delivery" && d.deliveryResolved) v += " (" + d.deliveryResolved + ")";
      lines.push(TERM_LABELS[t.key] + ": " + v);
    }
    lines.push("", "ब्रोकर, buyer, seller (demo: एक device, simulated roles) - तीनों ने हाँ कहा।", "सिर्फ़ clarity note, कानूनी/सबूत रिकॉर्ड नहीं।");
    body.textContent = lines.join("\n");
    det.appendChild(sum); det.appendChild(body); li.appendChild(det);
    ul.appendChild(li);
  }
}

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, listening = false, lastMicError = null;

if (!SR) {
  statusEl.textContent = "इस ब्राउज़र में voice input नहीं है। Chrome/Edge में खोलिए।";
  micBtn.disabled = true;
} else {
  rec = new SR();
  rec.lang = "hi-IN";
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  rec.onresult = ev => handle(ev.results[0][0].transcript);
  rec.onend = () => { listening = false; micBtn.classList.remove("listening"); if (!lastMicError) statusEl.textContent = "माइक दबाइए और डील बोलिए"; };
  rec.onerror = ev => {
    const msg = {
      "not-allowed": "माइक की अनुमति नहीं मिली। ब्राउज़र सेटिंग में माइक ऑन करिए।",
      "service-not-allowed": "माइक की अनुमति नहीं मिली। ब्राउज़र सेटिंग में माइक ऑन करिए।",
      "no-speech": "कुछ सुनाई नहीं दिया। फिर बोलिए।",
      "network": "voice सेवा के लिए इंटरनेट चाहिए।",
      "audio-capture": "माइक नहीं मिला। माइक लगाकर फिर कोशिश करिए।"
    }[ev.error] || ("माइक दिक्कत: " + ev.error);
    lastMicError = ev.error;   // keep the message visible: onend fires right after onerror
    statusEl.textContent = msg;
  };
}

// Typed input: same handler as speech, so it works when the mic or voice service is unavailable.
const typedForm = document.getElementById("typed-form");
if (typedForm) typedForm.addEventListener("submit", ev => {
  ev.preventDefault();
  const box = document.getElementById("typed");
  const text = box.value.trim();
  if (!text) return;
  box.value = "";
  handle(text);
});

micBtn.addEventListener("click", () => {
  if (!rec) return;
  if (listening) { rec.stop(); return; }
  listening = true;
  lastMicError = null;
  micBtn.classList.add("listening");
  statusEl.textContent = "सुन रहा हूँ...";
  rec.start();
});

render();


// ---- server mode: the deal is saved on the server and buyer/seller confirm on their own devices ----
// Falls back to the on-device simulation above when no server answers (e.g. static hosting).
const SHARED_KEY = "zubaan-pakki-shared-v1";   // [{ id, token }] broker tokens kept on this device
let sharedPoll = null;
function sharedList() { try { return JSON.parse(localStorage.getItem(SHARED_KEY)) || []; } catch { return []; } }

async function shareDeal() {
  const err = document.getElementById("shared-error");
  try {
    const out = await ZP.api("POST", "/api/deals", null, { brokerConfirmed: true, transcript: deal.transcript, terms: deal.terms });
    const list = sharedList(); list.push({ id: out.id, token: out.tokens.broker });
    localStorage.setItem(SHARED_KEY, JSON.stringify(list.slice(-20)));
    deal = null; currentQuestion = null;
    confirmPanel.hidden = true;
    speak("डील server पर सेव हो गई। Buyer और seller को उनके लिंक भेजिए।");
    showShared(out.id, out.tokens.broker, out.tokens);
  } catch (e) {
    if (e.code === "network") { appMode = "down"; paintMode(); }
    questionEl.textContent = "सेव नहीं हो पाया: " + e.message + "\n\nनोट वैसा ही है। फिर से ✓ दबाइए।";
  }
}

function linkFor(id, token) { return location.origin + "/party.html#d=" + encodeURIComponent(id) + "&t=" + encodeURIComponent(token); }

async function showShared(id, brokerToken, tokens) {
  const box = document.getElementById("shared");
  box.hidden = false;
  const err = document.getElementById("shared-error");
  const links = document.getElementById("shared-links");
  const paint = d => {
    document.getElementById("shared-state").textContent = ZP.STATUS_HI[d.status] + " (version " + d.version + ")";
    document.getElementById("shared-note").textContent = ZP.noteText(d);
    const ap = document.getElementById("shared-approvals"); ap.innerHTML = ""; ap.appendChild(ZP.approvalsEl(d));
    const act = document.activeElement, ctl = document.getElementById("shared-controls");
    if (!(ctl.contains(act) && act.tagName === "INPUT")) ZP.controls(ctl, d, brokerToken, paint, m => { err.textContent = m || ""; });
    if (d.status !== "pending" && sharedPoll) { clearInterval(sharedPoll); sharedPoll = null; }
  };
  if (tokens) {   // links are only shown right after creation; the server keeps only hashes
    links.innerHTML = "";
    for (const role of ["buyer", "seller"]) {
      const url = linkFor(id, tokens[role]);
      const p = document.createElement("p"); p.textContent = ZP.ROLE_HI[role] + " का लिंक:";
      const row = document.createElement("div"); row.className = "link-row"; row.textContent = url;
      const copy = document.createElement("button"); copy.textContent = "कॉपी";
      copy.onclick = async () => { try { await navigator.clipboard.writeText(url); copy.textContent = "कॉपी हो गया"; } catch { copy.textContent = "लिंक चुनकर कॉपी करें"; } };
      const wa = document.createElement("a"); wa.textContent = "WhatsApp पर भेजें"; wa.target = "_blank"; wa.rel = "noopener noreferrer";
      wa.href = "https://wa.me/?text=" + encodeURIComponent("ज़ुबान पक्की डील नोट: " + url);
      links.append(p, row, copy, wa);
    }
  }
  const load = async () => { try { paint((await ZP.api("GET", "/api/deals/" + id, brokerToken)).deal); if (appMode === "down") { appMode = "server"; paintMode(); } } catch (e) { err.textContent = e.message; if (e.code === "network") { appMode = "down"; paintMode(); } } };
  await load();
  if (sharedPoll) clearInterval(sharedPoll);
  sharedPoll = setInterval(load, 4000);
}

// appMode: "demo" (explicit: file:// or #demo, simulated roles on one device), "server" (real), "checking", "down"
let appMode = (!location.protocol.startsWith("http") || /(^|[#&])demo\b/.test(location.hash)) ? "demo" : "checking";
function paintMode() {
  let el = document.getElementById("mode");
  if (!el) return;
  const t = {
    demo: "DEMO MODE: एक ही device पर simulated roles। असली multi-user नहीं, कुछ server पर सेव नहीं होता।",
    server: "SERVER MODE: डील server पर सेव होती है। Buyer और seller अपने-अपने device पर पक्का करते हैं।",
    checking: "Server जाँच रहे हैं...",
    down: "SERVER नहीं मिला: डील सेव या शेयर नहीं होगी। (Demo के लिए पते के अंत में #demo जोड़िए।)",
  }[appMode];
  el.textContent = t; el.className = "mode mode-" + appMode;
  const stale = document.getElementById("shared-stale");
  if (stale) stale.hidden = appMode !== "down";
}
function checkServer() {
  if (appMode === "demo" || typeof fetch !== "function") return Promise.resolve();
  return fetch("/api/health").then(r => r.ok ? r.json() : null).then(j => {
    appMode = j && j.ok ? "server" : "down";
  }).catch(() => { appMode = "down"; }).then(() => {
    paintMode();
    if (appMode === "server") { const last = sharedList().slice(-1)[0]; if (last && !sharedPoll) showShared(last.id, last.token, null); }
  });
}
paintMode();
checkServer();
