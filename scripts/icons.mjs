// Renders the SVGs in assets/ to the extension's PNG icons and the Web Store
// promo tile. Run with `npm run icons` after `npm install`.
// The 16 px icon has its own simpler drawing (no prompt glyph) so it stays
// legible in the toolbar.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const assets = join(root, "assets");

function render(svgFile, width, outFile) {
  const svg = readFileSync(join(assets, svgFile), "utf8");
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: width },
    font: { loadSystemFonts: true, defaultFontFamily: "Helvetica" },
  });
  writeFileSync(join(root, outFile), resvg.render().asPng());
  console.log(`wrote ${outFile}`);
}

render("icon-small.svg", 16, "extension/icons/icon-16.png");
for (const size of [32, 48, 128]) render("icon.svg", size, `extension/icons/icon-${size}.png`);
render("promo.svg", 440, "assets/promo-440x280.png");

// The 1280x800 Web Store screenshot, with the Outlook crop inlined (resvg
// does not load relative image files by default).
{
  const png = readFileSync(join(assets, "outlook-buttons.png")).toString("base64");
  const svg = readFileSync(join(assets, "screenshot.svg"), "utf8").replace("OUTLOOK_PNG", `data:image/png;base64,${png}`);
  const resvg = new Resvg(svg, { fitTo: { mode: "width", value: 1280 }, font: { loadSystemFonts: true, defaultFontFamily: "Helvetica" } });
  writeFileSync(join(assets, "screenshot-1280x800.png"), resvg.render().asPng());
  console.log("wrote assets/screenshot-1280x800.png");
}
