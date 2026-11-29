# ज़ुबान पक्की (Zubaan Pakki)

Prototype: a voice-first "what did we forget?" check for wholesale textile deals.

A textile commission agent (dalal) speaks a deal out loud, e.g.
"Rahul Tex ko 60x60 cambric, das hazaar meter, 108 rupaye per metre."
The app finds which commonly-disputed terms were not said and asks only about
those, in short Hinglish questions:

- GST extra hai ya inclusive?
- freight/transport ka kharcha kiska?
- cash discount/kasar kitna?
- fold length kitna?
- shade/colour kaunsa?
- payment kitne din mein?
- delivery kab tak?

The agent answers by voice (yes/no buttons appear only at confirmation steps,
never for categorical questions). The app reads the complete terms back once;
the broker confirms, then the same finished note is shown separately to the
buyer, then to the seller. Each says "haan" or asks for a change; any change
request discards the draft so the deal is re-spoken. Only after all three -
broker, buyer and seller - agree is the deal note saved on the device.

## What this is (and is not)

- A clarity check before a deal is final. The deal note is **not** a legal
  contract or an evidentiary record.
- No automatic phone-call capture, no WhatsApp integration.
- All example counterparty names are fictional.
- Data stays on the device (localStorage). No backend.
- Voice recognition uses the browser's SpeechRecognition API and needs an
  internet connection; the rest of the app works offline (service worker).

## Run it

Open `index.html` in Chrome/Edge (mic needs permission and internet).
`demo.html#collecting`, `#review`, `#buyer`, `#seller`, `#saved` show the five
app states with scripted input (no mic needed).

## Tests

- `node tests/parser.test.js` - parser unit cases
- `tests/dom-flow.test.html` - headless DOM flow tests (open in a browser or
  `google-chrome --headless=new --dump-dom`), covers the full
  collect -> review -> broker confirm -> buyer confirm -> seller confirm ->
  save flow, the cancel path, buyer and seller change paths, persistence, and
  the mic-denied fallback.

All automated tests inject transcripts into the same handler the mic uses;
live-microphone behaviour itself is not machine-tested.
