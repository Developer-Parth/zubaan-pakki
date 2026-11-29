// Zubaan Pakki - pre-deal missing-term check for textile commission agents.
// Parses a spoken deal, finds which commonly-disputed terms are missing.
// Loaded before app.js in the browser; required by tests in Node.

// The terms textile agents commonly dispute (grounded in the research:
// GST, freight, cash discount/kasar, fold length, shade, delivery, payment days).
const REQUIRED_TERMS = [
  { key: "party", label: "kaunsa party (buyer ka naam)" },
  { key: "quantity", label: "kitna maal (metre/piece)" },
  { key: "fabric", label: "fabric/construction kya hai? (jaise 60x60 cambric)" },
  { key: "rate", label: "rate kitna" },
  { key: "gst", label: "GST extra hai ya inclusive?" },
  { key: "freight", label: "freight/transport ka kharcha kiska?" },
  { key: "cashDiscount", label: "cash discount/kasar kitna?" },
  { key: "foldLength", label: "fold length kitna? (cm ya inch boliye)" },
  { key: "shade", label: "shade/colour kaunsa?" },
  { key: "paymentDays", label: "payment kitne din mein?" },
  { key: "delivery", label: "delivery kab tak?" },
];

const hindiDigits = {
  "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पाँच": 5, "पांच": 5,
  "छह": 6, "छे": 6, "सात": 7, "आठ": 8, "नौ": 9, "दस": 10,
  "बीस": 20, "पच्चीस": 25, "तीस": 30, "चालीस": 40, "पचास": 50,
  "साठ": 60, "सत्तर": 70, "अस्सी": 80, "नब्बे": 90,
  "सौ": 100, "हज़ार": 1000, "हजार": 1000, "लाख": 100000,
  "ek": 1, "do": 2, "teen": 3, "tin": 3, "char": 4, "chaar": 4,
  "paanch": 5, "panch": 5, "chhah": 6, "chhe": 6, "saat": 7, "aath": 8,
  "nau": 9, "das": 10, "bees": 20, "pachees": 25, "tees": 30,
  "chalis": 40, "pachaas": 50, "saath": 60, "sattar": 70, "assi": 80,
  "nabbe": 90, "sau": 100, "hazaar": 1000, "hazar": 1000, "lakh": 100000,
};

function parseAmount(text) {
  const m = text.replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
  if (m) return parseFloat(m[1]);
  let total = 0, current = 0, found = false;
  for (const word of text.split(/\s+/)) {
    const val = hindiDigits[word];
    if (val == null) continue;
    found = true;
    if (val >= 100) { current = (current || 1) * val; total += current; current = 0; }
    else current += val;
  }
  return found ? total + current : null;
}

function hasAny(text, words) { return words.some(w => text.includes(w)); }

// Parse one spoken deal utterance into known terms + which required terms are missing.
function parseDeal(raw) {
  const text = " " + raw.toLowerCase()
    .replace(/(\d),(\d)/g, "$1$2")          // keep 10,000 -> 10000
    .replace(/[?!.,]/g, " ")
    .replace(/₹/g, " rupaye ") + " ";
  const terms = {};

  // Party: "Ramesh Textiles ko", "Sharma ji ka", "Gupta Fabrics se"
  const party = text.match(/([a-zA-Z\u0900-\u097F]+(?:\s+[a-zA-Z\u0900-\u097F]+){0,2}?)\s+(?:ko|को|se|से|ka|का)(?=\s)/);
  if (party) terms.party = party[1].trim().replace(/(^|\s)[a-z]/g, c => c.toUpperCase());

  // Quantity + unit (digits, then Hindi number words like "das hazaar metre")
  const qty = text.match(/(\d[\d,]*(?:\.\d+)?)\s*(metre|meter|mitar|मीटर|piece|pieces|पीस|than|ठान|kg|kilo|किलो)/);
  if (qty) terms.quantity = qty[1].replace(/,/g, "") + " " + qty[2];
  else {
    const unit = text.match(/(metre|meter|mitar|मीटर|piece|pieces|पीस|than|ठान|kg|kilo|किलो)/);
    if (unit) {
      const before = text.slice(0, unit.index).trim().split(/\s+/).slice(-3).join(" ");
      const n = parseAmount(before);
      if (n != null) terms.quantity = n + " " + unit[1];
    }
  }

  // Rate: "108 rupaye", "108 per metre", "rate 108"
  const rate = text.match(/(?:rate\s+)?(\d+(?:\.\d+)?)\s*(?:rupaye|rupees|rs|रुपये|रुपए)(?:\s*(?:per|\/|prati|प्रति)\s*(\w+))?/);
  if (rate) terms.rate = "₹" + rate[1] + (rate[2] ? "/" + rate[2] : "");

  // GST
  if (hasAny(text, ["gst extra", "जीएसटी extra", "gst alag", "gst plus"])) terms.gst = "GST extra";
  else if (hasAny(text, ["gst inclusive", "gst included", "gst included hai", "जीएसटी included", "gst ke saath", "gst samaa", "with gst"])) terms.gst = "GST inclusive";

  // Freight / transport
  if (hasAny(text, ["freight buyer", "transport buyer", "bhada buyer", "भाड़ा buyer"])) terms.freight = "Freight buyer ka";
  else if (hasAny(text, ["freight seller", "transport seller", "bhada seller", "भाड़ा seller"])) terms.freight = "Freight seller ka";
  else if (hasAny(text, ["freight included", "transport included", "freight free", "delivery free"])) terms.freight = "Freight included";

  // Fabric / construction: "60x60 cambric", "suiting", "dress material" - never silently dropped
  const constr = text.match(/(\d+\s*x\s*\d+\s+[a-zA-Z\u0900-\u097F]+)/);
  const fabricWords = [...text.matchAll(/(dress material|cambric|suiting|shirting|poplin|lawn|voile|mulmul|georgette|chiffon|denim|twill|drill|lycra|velvet|linen|khadi|silk|cotton|rayon|polyester|sarees?|kurti)/g)];
  if (constr) terms.fabric = constr[1].trim();
  else if (fabricWords.length) terms.fabric = fabricWords[fabricWords.length - 1][1];  // last occurrence: party names can carry fabric words

  // Cash discount / kasar: "2% kasar", "cash discount 2 percent", "nagad mein 2 kasar"
  const kasar = text.match(/(?:kasar|कसर|cash discount|नगद डिस्काउंट|nagad discount)[^\d]{0,10}(\d+(?:\.\d+)?)|(?:^|\s)(\d+(?:\.\d+)?)\s*(?:%|percent|प्रतिशत)\s*(?:kasar|कसर|discount)/);
  if (kasar) terms.cashDiscount = (kasar[1] || kasar[2]) + "% kasar";

  // Fold length WITH unit: "fold 90 cm", "100 cm ka fold", "fold length 100 inch"
  const fold = text.match(/fold(?:\s*length)?\s*(?:ka\s*)?(\d+(?:\.\d+)?)\s*(cm|centimeter|सेमी|inch|इंच|in)\b|(\d+(?:\.\d+)?)\s*(cm|centimeter|सेमी|inch|इंच)\s*ka\s*fold/);
  if (fold) terms.foldLength = (fold[1] || fold[3]) + " " + (fold[2] || fold[4]);

  // Shade / colour
  const shade = text.match(/(navy blue|sky blue|jet black|off white)\b/) || text.match(/(?:shade|कलर|colour|color)\s+(?:no\.?\s*)?(\w+)/) || text.match(/\b(red|black|white|grey|blue|green|maroon|beige)\b/);
  if (shade) terms.shade = shade[1];

  // Payment days: "payment 30 din", "30 din ka udhaar", "30 days credit"
  const pay = text.match(/(?:payment|paisa|पैसा|udhaar|उधार|credit)[^\d]{0,12}(\d+)\s*(?:din|दिन|days)/) || text.match(/(\d+)\s*(?:din|दिन|days)\s*(?:ka|की|mein|में)?\s*(?:payment|udhaar|उधार|credit)/);
  if (pay) terms.paymentDays = pay[1] + " din";

  // Delivery: "kal delivery", "delivery somvar", "15 tarikh tak"
  const del = text.match(/delivery\s+(?:tak\s+)?([a-zA-Z\u0900-\u097F]+(?:\s+\d+)?)|(\d+)\s*tarikh\s*tak|(\d+)\s*tarikh|by\s+(\w+day)/);
  if (del) terms.delivery = del[1] || (del[2] ? del[2] + " tarikh tak" : null) || (del[3] ? del[3] + " tarikh" : null) || del[4];

  const missing = REQUIRED_TERMS.filter(t => terms[t.key] == null).map(t => t.key);
  return { terms, missing };
}

// Answer to a follow-up question about one term.
function parseTermAnswer(key, raw) {
  const text = " " + raw.toLowerCase().replace(/[?!.,]/g, " ") + " ";
  if (/(pata nahi|nahi pata|nai pata|don't know|dont know|kuch nahi| समझ नहीं|पता नहीं)/.test(text)) return null;
  if (key === "gst") {
    if (hasAny(text, ["extra", "alag", "plus", "बाहर"])) return "GST extra";
    if (hasAny(text, ["inclusive", "included", "samaa", "saath", "साथ", "shamil", "शामिल"])) return "GST inclusive";
    return null;
  }
  if (key === "freight") {
    if (hasAny(text, ["buyer", "खरीददार", "khariddar", "party ka", "party"])) return "Freight buyer ka";
    if (hasAny(text, ["seller", "बेचने", "bechne", "apna", "hamara", "हमारा"])) return "Freight seller ka";
    if (hasAny(text, ["included", "free", "साथ", "shamil"])) return "Freight included";
    return null;
  }
  if (key === "paymentDays") {
    const m = text.match(/(\d+)\s*(?:din|दिन|days)/);
    return m ? m[1] + " din" : (parseAmount(text) != null ? parseAmount(text) + " din" : null);
  }
  if (key === "quantity") {
    const q = text.match(/(\d[\d,]*(?:\.\d+)?)\s*(metre|meter|mitar|मीटर|piece|pieces|पीस|than|ठान|kg|kilo|किलो)/);
    return q ? q[1].replace(/,/g, "") + " " + q[2] : null;
  }
  if (key === "rate") {
    const r = text.match(/(\d+(?:\.\d+)?)(?:\s*(?:rupaye|rupees|rs|रुपये|रुपए))?(?:\s*(?:per|\/|prati|प्रति)\s*(\w+))?/);
    return r ? "₹" + r[1] + (r[2] ? "/" + r[2] : "") : null;   // keep the rate basis when it was said
  }
  if (key === "cashDiscount") {
    const m = text.match(/(\d+(?:\.\d+)?)/);
    return m ? m[1] + "% kasar" : (hasAny(text, ["nahi", "नहीं", "no", "zero", "koi nahi"]) ? "No kasar" : null);
  }
  if (key === "foldLength") {
    const m = text.match(/(\d+(?:\.\d+)?)\s*(cm|centimeter|सेमी|inch|इंच|in)\b/);
    return m ? m[1] + " " + m[2] : null;   // unit required - bare number re-asks
  }
  if (key === "party" || key === "shade" || key === "delivery" || key === "fabric") {
    const cleaned = raw.trim();
    if (key === "delivery" && resolveDelivery(cleaned) == null) return null;  // need an explicit date, never a guess
    return cleaned.length ? cleaned : null;
  }
  return null;
}

// Resolve relative delivery words to an explicit date (deterministic; no guessing).
// Returns a hi-IN date string, or null when nothing resolvable is said.
function resolveDelivery(raw, now) {
  const t = " " + raw.toLowerCase() + " ";
  now = now || new Date();
  const add = n => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);
  let d = null;
  // Hindi "kal"/"parso" mean both yesterday/tomorrow style: only resolve with an explicit future marker.
  const FUT = /(aane wala|aane waala|आने वाला|agla|agle|अगला|अगले|tomorrow|day after tomorrow|next)/;
  const relAmbiguous = / (kal|parso|कल|परसों) /.test(t) && !FUT.test(t);
  if (relAmbiguous) d = null;
  else if (/ परसों | parso /.test(t) || /day after tomorrow/.test(t)) d = add(2);
  else if (/ कल | kal | tomorrow /.test(t)) d = add(1);
  else if (/ आज | aaj /.test(t)) d = add(0);
  else {
    const wd = t.match(/ (somvar|सोमवार|monday|mangalvar|मंगलवार|tuesday|budhvar|बुधवार|wednesday|guruvar|गुरुवार|virvar|वीरवार|thursday|shukravar|शुक्रवार|friday|shanivar|शनिवार|saturday|ravivar|रविवार|sunday) /);
    if (wd) {
      const map = { somvar:1,"सोमवार":1,monday:1, mangalvar:2,"मंगलवार":2,tuesday:2, budhvar:3,"बुधवार":3,wednesday:3, guruvar:4,"गुरुवार":4,virvar:4,"वीरवार":4,thursday:4, shukravar:5,"शुक्रवार":5,friday:5, shanivar:6,"शनिवार":6,saturday:6, ravivar:0,"रविवार":0,sunday:0 };
      const target = map[wd[1]];
      const diff = ((target - now.getDay()) + 7) % 7 || 7;   // next occurrence
      d = add(diff);
    } else {
      const tk = t.match(/ (\d{1,2}) (?:tarikh|तारीख|तारीख़) /) || t.match(/(\d{1,2}) (?:tarikh|तारीख|तारीख़)/);
      if (tk) {
        const day = parseInt(tk[1], 10);
        d = new Date(now.getFullYear(), now.getMonth(), day);
        if (d < add(0)) d = new Date(now.getFullYear(), now.getMonth() + 1, day);  // upcoming
      }
    }
  }
  return d ? d.toLocaleDateString("hi-IN", { day: "numeric", month: "long", year: "numeric" }) : null;
}

// True when a delivery phrase carries no date info at all (needs clarification, not a guess).
function deliveryNeedsClarification(raw) {
  const t = " " + raw.toLowerCase() + " ";
  return resolveDelivery(raw) == null;
}

const TERM_LABELS = Object.fromEntries(REQUIRED_TERMS.map(t => [t.key, t.label]));

if (typeof module !== "undefined") module.exports = { parseDeal, parseTermAnswer, REQUIRED_TERMS, TERM_LABELS, parseAmount, resolveDelivery, deliveryNeedsClarification };
