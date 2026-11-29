// Run with: node tests/parser.test.js
const { parseDeal, parseTermAnswer } = require("../parser.js");

let failed = 0;
function expect(name, cond) { if (!cond) { failed++; console.error("FAIL", name); } }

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
d = parseDeal("Agarwal Bros ko 1000 metre poplin 45 rupaye, 2 percent kasar, fold 60");
expect("kasar", d.terms.cashDiscount === "2% kasar");
expect("fold", d.terms.foldLength === "60");
expect("ans kasar", parseTermAnswer("cashDiscount", "2 percent") === "2% kasar");
expect("ans no kasar", parseTermAnswer("cashDiscount", "koi nahi") === "No kasar");
expect("ans fold", parseTermAnswer("foldLength", "60") === "60");
expect("ans unclear", parseTermAnswer("shade", "pata nahi") === null);

console.log(failed ? `${failed} failure(s)` : "all parser cases pass");
process.exit(failed ? 1 : 0);
