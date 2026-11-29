const fs = require("fs");
const path = require("path");
const { createServer } = require("./app.js");
const dir = process.env.DATA_DIR || path.join(__dirname, "..", "data");
fs.mkdirSync(dir, { recursive: true });
const port = Number(process.env.PORT) || 8080;
createServer({ dbFile: path.join(dir, "zubaan.db") }).listen(port, "0.0.0.0", () => console.log("Zubaan Pakki on :" + port));
