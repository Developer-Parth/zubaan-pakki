// Run with: node tests/parser.test.js
const { parseDeal, parseTermAnswer, REQUIRED_TERMS, resolveDelivery, deliveryNeedsClarification } = require("../parser.js");

let failed = 0;
function expect(name, cond) { if (!cond) { failed++; console.error("FAIL", name); } }

expect("rate answer keeps basis", parseTermAnswer("rate", "110 rupaye per metre") === "₹110/metre");
expect("rate answer slash basis", parseTermAnswer("rate", "Rs 110/metre") === "₹110/metre");
expect("rate answer bare number has no basis", parseTermAnswer("rate", "110") === "₹110");
// 1. full-ish deal: party, quantity, rate found; gst/freight/shade/payment/delivery missing
let d = parseDeal("Sharma Textiles ko 10,000 metre suiting, 108 rupaye per metre");
expect("party", d.terms.party === "Sharma Textiles");
expect("quantity", d.terms.quantity === "10000 metre");
expect("rate", d.terms.rate === "₹108/metre");
expect("missing gst", d.missing.includes("gst"));
expect("missing freight", d.missing.includes("freight"));
expect("missing shade", d.missing.includes("shade"));
expect("missing paymentDays", d.missing.includes("paymentDays"));
expect("missing delivery", d.missing.includes("delivery"));
expect("party not missing", !d.missing.includes("party"));

// 2. richer deal: fewer missing
d = parseDeal("Gupta Fabrics se 500 than shirting, rate 62 rupaye, gst extra, freight included, payment 30 din, shade navy blue");
expect("party2", d.terms.party === "Gupta Fabrics");
expect("gst extra", d.terms.gst === "GST extra");
expect("freight incl", d.terms.freight === "Freight included");
expect("pay30", d.terms.paymentDays === "30 din");
expect("shade", d.terms.shade === "navy blue");
expect("delivery missing", d.missing.includes("delivery"));

// 3. gst inclusive variant
d = parseDeal("Agarwal Bros ko 1000 metre poplin 45 rupaye, gst inclusive, delivery kal");
expect("gst inclusive", d.terms.gst === "GST inclusive");
expect("delivery kal", d.terms.delivery === "kal");

// 4. payment phrased as udhaar
d = parseDeal("Verma Sarees ko 200 piece dress material 300 rupaye, 45 din ka udhaar");
expect("45 din", d.terms.paymentDays === "45 din");

// 5. term answers
expect("ans gst extra", parseTermAnswer("gst", "extra hai") === "GST extra");
expect("ans gst incl", parseTermAnswer("gst", "inclusive, shamil hai") === "GST inclusive");
expect("ans freight buyer", parseTermAnswer("freight", "buyer ka") === "Freight buyer ka");
expect("ans freight seller", parseTermAnswer("freight", "hamara hai") === "Freight seller ka");
expect("ans pay 60", parseTermAnswer("paymentDays", "60 din") === "60 din");
expect("ans shade", parseTermAnswer("shade", "shade 12") === "shade 12");
expect("ans junk", parseTermAnswer("gst", "pata nahi") === null);

// 6. Hindi number quantity (draft example) + kasar + fold
d = parseDeal("Rahul Tex ko 60x60 cambric, das hazaar meter, 108 pe fix");
expect("hindi qty", d.terms.quantity === "10000 meter");
expect("party hindi", d.terms.party === "Rahul Tex");
d = parseDeal("Agarwal Bros ko 1000 metre poplin 45 rupaye, 2 percent kasar, fold 90 cm");
expect("kasar", d.terms.cashDiscount === "2% kasar");
expect("fold with unit", d.terms.foldLength === "90 cm");
expect("ans kasar", parseTermAnswer("cashDiscount", "2 percent") === "2% kasar");
expect("ans no kasar", parseTermAnswer("cashDiscount", "koi nahi") === "No kasar");
expect("ans fold with unit", parseTermAnswer("foldLength", "90 cm") === "90 cm");
expect("ans fold bare number re-asks", parseTermAnswer("foldLength", "90") === null);
expect("ans unclear", parseTermAnswer("shade", "pata nahi") === null);

// 7. construction like 60x60 is NOT a fold length; fold needs the fold word
d = parseDeal("Rahul Tex ko 60x60 cambric, das hazaar meter, 108 pe fix");
expect("60x60 not fold", d.terms.foldLength == null);
expect("fold missing after 60x60", d.missing.includes("foldLength"));
d = parseDeal("Agarwal Bros ko 2000 metre poplin 45 rupaye, fold 90");
expect("fold 90 without unit still missing", d.terms.foldLength == null && d.missing.includes("foldLength"));
d = parseDeal("Agarwal Bros ko 2000 metre poplin 45 rupaye, fold 90 cm");
expect("fold 90 cm", d.terms.foldLength === "90 cm");
d = parseDeal("Agarwal Bros ko 2000 metre poplin 45 rupaye, 100 cm ka fold");
expect("100 cm ka fold", d.terms.foldLength === "100 cm");
d = parseDeal("Agarwal Bros ko 2000 metre poplin 45 rupaye, fold length 100 inch");
expect("fold length 100 inch", d.terms.foldLength === "100 inch");
// bare 60 in a deal utterance is not a fold
d = parseDeal("Gupta Fabrics se 60 than shirting, rate 62 rupaye");
expect("bare 60 qty not fold", d.terms.foldLength == null && d.terms.quantity === "60 than");
// but as the direct answer to the fold question, a bare number is the answer
// fabric / construction preservation
d = parseDeal("Rahul Tex ko 60x60 cambric, das hazaar meter, 108 pe fix");
expect("fabric construction kept", d.terms.fabric === "60x60 cambric");
d = parseDeal("Sharma Textiles ko 10,000 metre suiting, 108 rupaye per metre");
expect("fabric keyword kept", d.terms.fabric === "suiting");
d = parseDeal("Verma Sarees ko 200 piece dress material 300 rupaye");
expect("dress material kept", d.terms.fabric === "dress material");
d = parseDeal("Gupta Fabrics se 500 than, rate 62 rupaye");
expect("fabric asked when absent", d.terms.fabric == null && d.missing.includes("fabric"));
// relative delivery resolves to an explicit date, deterministically
const now = new Date();
const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toLocaleDateString("hi-IN", { day: "numeric", month: "long", year: "numeric" });
expect("bare kal NOT guessed", resolveDelivery("kal tak", now) === null && deliveryNeedsClarification("kal tak"));
expect("bare parso NOT guessed", resolveDelivery("parso delivery", now) === null);
expect("aane wala kal resolves", resolveDelivery("aane wala kal", now) === tomorrow);
expect("tomorrow resolves", resolveDelivery("tomorrow", now) === tomorrow);
expect("delivery answer kal rejected", parseTermAnswer("delivery", "kal tak") === null);
expect("delivery answer date accepted", parseTermAnswer("delivery", "30 tarikh tak") != null);
expect("startDeal-style: parseDeal kal delivery flagged", deliveryNeedsClarification(parseDeal("Rahul Tex ko kal delivery").terms.delivery || "kal"));
expect("vague delivery not guessed", resolveDelivery("jab maal ready ho", now) === null && deliveryNeedsClarification("jab maal ready ho"));

console.log(failed ? `${failed} failure(s)` : "all parser cases pass");
process.exit(failed ? 1 : 0);
