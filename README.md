# ज़ुबान पक्की (Zubaan Pakki)

Prototype: a voice-first "what did we forget?" check for wholesale textile deals.

A textile commission agent (dalal) speaks a deal out loud, e.g.
"Rahul Tex ko 60x60 cambric, das hazaar meter, 108 rupaye per metre."
The app finds which commonly-disputed terms were not said and asks only about
those, in short Hinglish questions:

- fabric/construction kya hai? (extracted from the utterance, e.g. "60x60 cambric", or asked)
- GST extra hai ya inclusive?
- freight/transport ka kharcha kiska?
- cash discount/kasar kitna?
- fold length kitna? (unit required - cm/inch; a bare number is asked again)
- shade/colour kaunsa?
- payment kitne din mein?
- delivery kab tak?

The agent answers by voice (yes/no buttons appear only at confirmation steps,
never for categorical questions). The review shows the original spoken
transcript next to the structured terms, preserves the fabric/construction
("60x60 cambric"), and resolves delivery to an explicit date only when it is unambiguous ("30 tarikh", "aane wala kal"); a bare "kal"/"parso" is re-asked, never guessed
"तारीख़ पक्की करें" instead. The app reads the complete terms back once;
the broker confirms, then the same finished note is shown separately to the
buyer, then to the seller. Each says "haan" or asks for a change. A change
request opens an amendment: the term is re-asked, then ALL approvals reset -
broker, buyer and seller each confirm again. Only after all three agree is
the deal marked agreed. In server mode the note is stored on the server; in demo mode it is saved on the device only, with the original transcript attached.

Two modes. With the Node server running, the broker's confirmed note is saved
in a SQLite database and the buyer and the seller each get their own link and
confirm on their own device (see "Server" below). Without a server (static
hosting, or opening `index.html` as a file), the old on-device simulation of the
three roles still works.

Identity limitation: a party link only shows that someone has the link. There
are no user accounts and nothing here verifies who a buyer or seller is.

## What this is (and is not)

- A clarity check before a deal is final. The deal note is **not** a legal
  contract or an evidentiary record.
- No automatic phone-call capture, no WhatsApp integration.
- All example counterparty names are fictional.
- Server mode stores deals in SQLite on the server. Anyone holding a party link
  can act for that party. No accounts, no payments, no WhatsApp integration.
- The audit history is a hash chain that only detects casual edits of stored
  rows. It is not tamper-proof and not a legal record.
- Voice recognition uses the browser's SpeechRecognition API and needs an
  internet connection. The app shell can load from cache offline, but in server
  mode saving, sharing and confirming need the server and are refused without it.

## Server

`node --no-warnings server/index.js` (Node 22+, no npm packages, no keys).
Environment: `PORT` (default 8080), `DATA_DIR` (default `./data`, holds the
SQLite file). API: `POST /api/deals`, `GET /api/deals/:id`,
`POST /api/deals/:id/confirm|amend|cancel`, `GET /api/deals/:id/history`, with
the party token in the `x-party-token` header. Confirm and amend carry the deal
version; a stale version gets 409. An amend raises the version and resets all
approvals. The deal is "agreed" only when all three approved the same version.
The server re-validates every term and never trusts the browser.
Party link format: `/party.html#d=<dealId>&t=<token>` (token in the fragment).

## Run it

**Real (server) mode, the one to judge:** start the server, then open it over http.

    node --no-warnings server/index.js      # Node 22+, no packages, no keys
    # or: docker compose up --build         # see below

Open http://localhost:8080. A green **SERVER MODE** banner at the top means deals
are saved in SQLite and buyer and seller get their own links. If you instead see a
yellow **DEMO MODE** banner, no server is involved: the page was opened as a file
or with `#demo`, and the three roles are simulated on one device and nothing is
shared or saved on a server. A red banner means the server could not be reached;
the app then refuses to save or confirm.

Voice needs Chrome or Edge with a microphone permission and internet. If voice is
not available, type the deal into the box under the mic: it runs the same flow.
`demo.html#collecting`, `#review`, `#buyer`, `#seller`, `#saved` show the five
app states with scripted input (no mic needed).

## Tests

- `node tests/parser.test.js` - parser unit cases
- `node --no-warnings tests/api.test.js` - API tests against a real server and
  SQLite file: validation, party isolation, no token leakage, stale versions,
  concurrent amends and confirms, restart persistence, rate limit
- `node --no-warnings tests/e2e.test.js` - needs Chrome; broker, buyer and
  seller pages in separate browser contexts on one machine (not real phones)
- `node tests/sw.test.js` - service worker behaviour
- `tests/dom-flow.test.html` - headless DOM flow tests (open in a browser or
  `google-chrome --headless=new --dump-dom`), covers the full
  collect -> review -> broker confirm -> buyer confirm -> seller confirm ->
  save flow, the cancel path, buyer and seller change paths, persistence, and
  the mic-denied fallback.

All automated tests inject transcripts into the same handler the mic uses;
live-microphone behaviour itself is not machine-tested.

## Run with Docker Compose

    docker compose up --build

Then open http://localhost:8080. No `.env` file or keys are needed (see `.env.example`).
The container runs the Node server and keeps the SQLite file in the `zubaan-data` volume. Voice input uses the browser's SpeechRecognition,
so it needs Chrome or Edge with internet. `demo.html#review` (and `#collecting`, `#buyer`,
`#seller`, `#saved`) shows each state without a microphone.
Note: the compose file has not been run in the build environment (Docker was not available there).
