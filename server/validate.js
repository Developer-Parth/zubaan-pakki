// Server-side validation of deal terms. The browser parser is a convenience;
// the server never trusts it and re-checks every field.
const { REQUIRED_TERMS, parseTermAnswer, deliveryNeedsClarification, resolveDelivery } = require("../parser.js");

const KEYS = REQUIRED_TERMS.map(t => t.key);
const MAX_FIELD = 200;
const MAX_TRANSCRIPT = 1000;

class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

function clean(s) {
  return String(s).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}

// terms: object of the 11 required keys, each a non-empty string.
function validateTerms(terms) {
  if (!terms || typeof terms !== "object" || Array.isArray(terms)) throw new HttpError(400, "bad_terms", "terms must be an object");
  const out = {};
  const missing = [];
  for (const k of KEYS) {
    const v = terms[k];
    if (typeof v !== "string" || !clean(v)) { missing.push(k); continue; }
    const c = clean(v);
    if (c.length > MAX_FIELD) throw new HttpError(400, "too_long", `${k} is longer than ${MAX_FIELD} characters`);
    out[k] = c;
  }
  if (missing.length) { const e = new HttpError(400, "missing_terms", "missing terms: " + missing.join(", ")); e.missing = missing; throw e; }
  for (const k of Object.keys(terms)) if (!KEYS.includes(k)) throw new HttpError(400, "unknown_term", "unknown term: " + k);
  if (!/\d/.test(out.quantity)) throw new HttpError(400, "bad_quantity", "quantity needs a number");
  if (!/\d/.test(out.rate)) throw new HttpError(400, "bad_rate", "rate needs a number");
  if (deliveryNeedsClarification(out.delivery)) throw new HttpError(400, "ambiguous_delivery", "delivery needs an explicit date, not a bare kal or parso");
  return out;
}

function validateTranscript(t) {
  if (typeof t !== "string" || !clean(t)) throw new HttpError(400, "bad_transcript", "transcript is required");
  if (t.length > MAX_TRANSCRIPT) throw new HttpError(400, "too_long", "transcript too long");
  return clean(t);
}

// An amendment names one term and gives the new answer in the same words a
// person would speak; it goes through the same parser as the original question.
function validateAmend(body, current) {
  if (!body || !KEYS.includes(body.term)) throw new HttpError(400, "bad_term", "term must be one of: " + KEYS.join(", "));
  if (typeof body.value !== "string" || !clean(body.value)) throw new HttpError(400, "bad_value", "value is required");
  if (body.value.length > MAX_FIELD) throw new HttpError(400, "too_long", "value too long");
  const parsed = parseTermAnswer(body.term, clean(body.value));
  if (parsed == null) throw new HttpError(422, "unclear_value", "could not understand that value for " + body.term);
  // Never change the commercial meaning silently: if the old rate had a basis (per metre, per than...),
  // the new rate must say its basis too.
  if (body.term === "rate" && current && /\//.test(current.rate || "") && !/\//.test(parsed)) {
    throw new HttpError(422, "rate_basis_needed", "the old rate was " + current.rate + ", so say the basis too, e.g. 110 per metre");
  }
  return { term: body.term, value: parsed };
}

module.exports = { KEYS, HttpError, validateTerms, validateTranscript, validateAmend, resolveDelivery, clean };
