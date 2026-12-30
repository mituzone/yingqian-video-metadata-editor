const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname);
const read = (name) => fs.readFileSync(path.join(root, name), "utf8").replace(/^\uFEFF/, "");
const demo = fs.readFileSync(path.join(root, "demo.mp4")).toString("base64");
const html = read("source-index.html")
  + read("source-core.js") + "\n"
  + read("source-ui.js").replace("DEMO_DATA", demo) + "\n"
  + read("source-import.js") + "\n</script></body></html>\n";

fs.writeFileSync(path.join(root, "index.html"), html, "utf8");
console.log(`Built index.html (${Buffer.byteLength(html)} bytes)`);

