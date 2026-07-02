import fs from "node:fs";
import path from "node:path";

function patchQrBorder() {
  const target = path.resolve("node_modules/qr/index.js");
  const source = fs.readFileSync(target, "utf8");
  const needle = "if (!Number.isSafeInteger(border) || border <= 0)";
  const replacement = "if (!Number.isSafeInteger(border) || border < 0)";

  if (!source.includes(needle)) {
    if (source.includes(replacement)) {
      return;
    }

    throw new Error("RainbowKit QR border patch target was not found.");
  }

  fs.writeFileSync(target, source.replaceAll(needle, replacement));
}

function patchRainbowKitLocales() {
  const targets = [
    path.resolve("node_modules/@rainbow-me/rainbowkit/dist/index.js"),
    path.resolve("node_modules/@rainbow-me/rainbowkit/dist/components/chunk-E5IRXM5F.js")
  ];

  for (const target of targets) {
    const source = fs.readFileSync(target, "utf8");
    const enMatch = source.match(/case "en":\s+case "en-US":\s+return \(await import\("([^"]+)"\)\)\.default;/);

    if (!enMatch) {
      throw new Error(`RainbowKit English locale import was not found in ${target}.`);
    }

    const replacement = `var fetchTranslations = async (_locale) => {\n  return (await import("${enMatch[1]}")).default;\n};`;

    if (source.includes(replacement)) {
      continue;
    }

    const patched = source.replace(/var fetchTranslations = async \(locale\) => \{\n  switch \(locale\) \{[\s\S]*?\n  \}\n\};/, replacement);

    if (patched === source) {
      throw new Error(`RainbowKit locale patch target was not found in ${target}.`);
    }

    fs.writeFileSync(target, patched);
  }
}

patchQrBorder();
patchRainbowKitLocales();
