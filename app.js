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
  deal = { terms: parsed.terms, queue: parsed.missing.slice(), stage: "collecting" };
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
  deal.queue.shift();
  heardEl.textContent = "“" + raw + "”";
  if (deal.queue.length === 0) beginReview();
  else askNext();
  return true;
}

function termsText() {
  return REQUIRED_TERMS_ORDER().map(k => `${TERM_LABELS[k]}: ${deal.terms[k]}`).join("\n");
}
function REQUIRED_TERMS_ORDER() { return REQUIRED_TERMS.map(t => t.key); }

function beginReview() {
  deal.stage = "reviewing";
  currentQuestion = null;
  const full = "पूरी डील सुनिए:\n" + termsText();
  questionEl.textContent = full + "\n\nब्रोकर पक्का करे: बोलिए \"हाँ\" या ✓ दबाइए।";
  confirmPanel.hidden = false;
  confirmActions.hidden = false;
  speak("पूरी डील सुनिए। " + REQUIRED_TERMS_ORDER().map(k => `${TERM_LABELS[k]} - ${deal.terms[k]}`).join(". "), "");
}

function agentConfirm() {
  deal.stage = "buyer-confirm";
  currentQuestion = null;
  const note = "पूरी डील:\n" + termsText();
  questionEl.textContent = note + "\n\nब्रोकर ने पक्का किया। अब यही नोट BUYER को अलग से दिखाएँ - buyer बोले \"हाँ\" या \"change\"।";
  confirmPanel.hidden = false;
  confirmActions.hidden = false;
  speak("ब्रोकर ने पक्का किया। अब buyer से सुनवाइए।", "");
}

function buyerConfirm() {
  deal.stage = "seller-confirm";
  currentQuestion = null;
  const note = "पूरी डील:\n" + termsText();
  questionEl.textContent = note + "\n\nब्रोकर और buyer राज़ी। अब यही नोट SELLER को अलग से दिखाएँ - seller बोले \"हाँ\" या \"change\"।";
  confirmPanel.hidden = false;
  confirmActions.hidden = false;
  speak("buyer राज़ी। अब seller से सुनवाइए।", "");
}

function confirmDeal() {
  const note = { terms: { ...deal.terms }, at: new Date().toISOString() };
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

const YES = /^(हाँ|हां|haan|han|yes|ha|sahi|ठीक|theek|ok|okay|pakka|पक्का|save)(?=$|[\s.!])/i;
const NO = /^(नहीं|nahi|nahin|no|cancel|galat|गलत|mat|मत)(?=$|[\s.!])/i;

function handle(raw) {
  heardEl.textContent = "“" + raw + "”";
  if (deal) {
    if (deal.stage === "reviewing") {
      if (YES.test(raw.trim())) { agentConfirm(); return; }
      if (NO.test(raw.trim())) { cancelDeal(); return; }
    }
    if (deal.stage === "buyer-confirm") {
      if (YES.test(raw.trim())) { buyerConfirm(); return; }
      deal = null;
      confirmPanel.hidden = true;
      speak("buyer ने change माँगा। बदली हुई डील शुरू से फिर बोलिए।");
      render();
      return;
    }
    if (deal.stage === "seller-confirm") {
      if (YES.test(raw.trim())) { confirmDeal(); return; }
      deal = null;
      confirmPanel.hidden = true;
      speak("seller ने change माँगा। बदली हुई डील शुरू से फिर बोलिए।");
      render();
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
    li.textContent = `${d.terms.party || "Party"} - ${d.terms.quantity || "?"} @ ${d.terms.rate || "?"} (${new Date(d.at).toLocaleString("hi-IN")})`;
    ul.appendChild(li);
  }
}

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, listening = false;

if (!SR) {
  statusEl.textContent = "इस ब्राउज़र में voice input नहीं है। Chrome/Edge में खोलिए।";
  micBtn.disabled = true;
} else {
  rec = new SR();
  rec.lang = "hi-IN";
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  rec.onresult = ev => handle(ev.results[0][0].transcript);
  rec.onend = () => { listening = false; micBtn.classList.remove("listening"); statusEl.textContent = "माइक दबाइए और डील बोलिए"; };
  rec.onerror = ev => {
    const msg = {
      "not-allowed": "माइक की अनुमति नहीं मिली। ब्राउज़र सेटिंग में माइक ऑन करिए।",
      "service-not-allowed": "माइक की अनुमति नहीं मिली। ब्राउज़र सेटिंग में माइक ऑन करिए।",
      "no-speech": "कुछ सुनाई नहीं दिया। फिर बोलिए।",
      "network": "voice सेवा के लिए इंटरनेट चाहिए।",
      "audio-capture": "माइक नहीं मिला। माइक लगाकर फिर कोशिश करिए।"
    }[ev.error] || ("माइक दिक्कत: " + ev.error);
    statusEl.textContent = msg;
  };
}

micBtn.addEventListener("click", () => {
  if (!rec) return;
  if (listening) { rec.stop(); return; }
  listening = true;
  micBtn.classList.add("listening");
  statusEl.textContent = "सुन रहा हूँ...";
  rec.start();
});

render();
