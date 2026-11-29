// Shared browser code for the broker page and the buyer/seller page.
const ZP = (() => {
  const ERR = {
    broker_not_confirmed: "ब्रोकर की पुष्टि चाहिए।",
    missing_terms: "कुछ बातें अभी बाकी हैं।",
    ambiguous_delivery: "डिलीवरी की पक्की तारीख़ चाहिए, सिर्फ़ 'kal' या 'parso' नहीं।",
    bad_quantity: "माल की मात्रा में संख्या चाहिए।",
    bad_rate: "रेट में संख्या चाहिए।",
    stale_version: "इस बीच डील बदल गई है। नया नोट देखकर फिर से पक्का करें।",
    not_pending: "यह डील अब बदली नहीं जा सकती।",
    rate_basis_needed: "पुराना रेट basis के साथ था (जैसे per metre)। नया रेट भी basis के साथ लिखिए, जैसे: 110 rupaye per metre।",
    unclear_value: "यह बात समझ नहीं आई। दूसरे शब्दों में लिखिए।",
    not_found: "डील नहीं मिली। लिंक जाँच लीजिए।",
    rate_limited: "बहुत ज़्यादा अनुरोध। थोड़ी देर बाद कोशिश करें।",
    too_large: "संदेश बहुत बड़ा है।",
    broker_only: "यह सिर्फ़ ब्रोकर कर सकता है।",
    network: "सर्वर से जुड़ नहीं पाए। इंटरनेट देखिए और फिर कोशिश करिए।",
  };
  const ROLE_HI = { broker: "ब्रोकर", buyer: "Buyer", seller: "Seller" };

  async function api(method, path, token, body) {
    let r;
    try {
      r = await fetch(path, { method, headers: { "content-type": "application/json", ...(token ? { "x-party-token": token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    } catch { const e = new Error(ERR.network); e.code = "network"; throw e; }
    let j = null; try { j = await r.json(); } catch {}
    if (!r.ok) { const code = j && j.error && j.error.code; const e = new Error(ERR[code] || (j && j.error && j.error.message) || "कुछ गड़बड़ हुई"); e.code = code || "unknown"; e.status = r.status; throw e; }
    return j;
  }

  function termLine(deal, k) {
    let v = deal.terms[k];
    if (k === "delivery" && deal.deliveryResolved) v += " (" + deal.deliveryResolved + ")";
    return TERM_LABELS[k] + ": " + v;
  }
  function noteText(deal) {
    return "मूल बोली: \"" + deal.transcript + "\"\n\n" + REQUIRED_TERMS.map(t => termLine(deal, t.key)).join("\n");
  }
  const STATUS_HI = { pending: "इंतज़ार में: तीनों की पुष्टि बाकी", agreed: "तीनों राज़ी (clarity note)", cancelled: "रद्द" };

  function approvalsEl(deal) {
    const ul = document.createElement("ul");
    ul.className = "approvals";
    for (const role of ["broker", "buyer", "seller"]) {
      const li = document.createElement("li");
      li.textContent = (deal.approvals[role] ? "✓ " : "… ") + ROLE_HI[role] + (deal.approvals[role] ? " ने पक्का किया" : " का इंतज़ार");
      ul.appendChild(li);
    }
    return ul;
  }

  // Controls for one deal. onChange(deal) is called with the fresh deal after any action.
  function controls(box, deal, token, onChange, showError) {
    box.innerHTML = "";
    const act = async (fn) => { try { onChange((await fn()).deal); showError(""); } catch (e) { showError(e.message); if (e.code === "stale_version") refresh(); } };
    const refresh = async () => { try { onChange((await api("GET", "/api/deals/" + deal.id, token)).deal); } catch {} };
    if (deal.status !== "pending") return;
    if (!deal.approvals[deal.you]) {
      const yes = document.createElement("button"); yes.className = "yes"; yes.textContent = "✓ हाँ, यह नोट पक्का";
      yes.onclick = () => act(() => api("POST", `/api/deals/${deal.id}/confirm`, token, { version: deal.version }));
      box.appendChild(yes);
    } else {
      const p = document.createElement("p"); p.className = "note"; p.textContent = "आपने इस version को पक्का किया है। बाकी लोगों का इंतज़ार।"; box.appendChild(p);
    }
    const det = document.createElement("details");
    const sum = document.createElement("summary"); sum.textContent = "कोई बात बदलवानी है?"; det.appendChild(sum);
    const sel = document.createElement("select"); sel.setAttribute("aria-label", "कौन सी बात");
    for (const t of REQUIRED_TERMS) { const o = document.createElement("option"); o.value = t.key; o.textContent = t.label; sel.appendChild(o); }
    const inp = document.createElement("input"); inp.type = "text"; inp.maxLength = 200; inp.placeholder = "नया जवाब, जैसे: 110 rupaye per metre";
    const go = document.createElement("button"); go.textContent = "बदलाव भेजें (सबको फिर पक्का करना होगा)";
    go.onclick = () => { if (!inp.value.trim()) { showError("नया जवाब लिखिए।"); return; } act(() => api("POST", `/api/deals/${deal.id}/amend`, token, { version: deal.version, term: sel.value, value: inp.value })); };
    det.append(sel, inp, go); box.appendChild(det);
    if (deal.you === "broker") {
      const c = document.createElement("button"); c.className = "no"; c.textContent = "✗ डील रद्द करें";
      c.onclick = () => act(() => api("POST", `/api/deals/${deal.id}/cancel`, token, {}));
      box.appendChild(c);
    }
  }

  return { api, noteText, approvalsEl, controls, STATUS_HI, ROLE_HI, ERR };
})();
