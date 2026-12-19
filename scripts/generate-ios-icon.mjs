import { copyFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "..");
const resourcesDir = path.join(root, "resources");
const sourcePath = path.join(resourcesDir, "limitless-wordmark.jpg");
const iconPath = path.join(resourcesDir, "icon.png");
const splashPath = path.join(resourcesDir, "splash.png");
const publicLogoPath = path.join(root, "public/brand/limitless-logo.png");
const publicInkPath = path.join(root, "public/brand/limitless-logo-ink.png");
const publicIconPath = path.join(root, "public/icons/limitless-icon.png");

const BLACK = { r: 0, g: 0, b: 0, alpha: 1 };

async function transparentWordmark() {
  const { data, info } = await sharp(sourcePath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  for (let index = 0; index < data.length; index += 4) {
    const red = data[index];
    const green = data[index + 1];
    const blue = data[index + 2];
    if (red < 28 && green < 28 && blue < 28) {
      data[index + 3] = 0;
    }
  }

  return sharp(data, {
    raw: {
      width: info.width,
      height: info.height,
      channels: 4,
    },
  })
    .png()
    .toBuffer();
}

async function inkWordmark(wordmark) {
  const { data, info } = await sharp(wordmark)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  for (let index = 0; index < data.length; index += 4) {
    if (data[index + 3] === 0) continue;

    const red = data[index];
    const green = data[index + 1];
    const blue = data[index + 2];
    const max = Math.max(red, green, blue);
    const min = Math.min(red, green, blue);
    const saturation = max === 0 ? 0 : (max - min) / max;
    const isGold =
      red > 140 &&
      green > 80 &&
      blue < 160 &&
      red > blue + 40 &&
      saturation > 0.28;

    if (isGold) continue;

    data[index] = 17;
    data[index + 1] = 17;
    data[index + 2] = 18;
  }

  return sharp(data, {
    raw: {
      width: info.width,
      height: info.height,
      channels: 4,
    },
  })
    .png()
    .toBuffer();
}

async function trimmedWordmark(wordmark) {
  const { data, info } = await sharp(wordmark)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  let minX = info.width;
  let maxX = 0;
  let minY = info.height;
  let maxY = 0;

  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * 4 + 3] === 0) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  return sharp(wordmark)
    .extract({
      left: minX,
      top: minY,
      width: maxX - minX + 1,
      height: maxY - minY + 1,
    })
    .png()
    .toBuffer();
}

async function containOnCanvas(input, width, height, maxWidthRatio) {
  const fitted = await sharp(input)
    .resize({
      width: Math.round(width * maxWidthRatio),
      fit: "inside",
    })
    .png()
    .toBuffer();

  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: BLACK,
    },
  })
    .composite([{ input: fitted, gravity: "center" }])
    .png()
    .toBuffer();
}

await mkdir(resourcesDir, { recursive: true });
await mkdir(path.dirname(publicLogoPath), { recursive: true });
await mkdir(path.dirname(publicIconPath), { recursive: true });

const wordmark = await transparentWordmark();
await sharp(wordmark).toFile(publicLogoPath);
await sharp(await inkWordmark(wordmark)).toFile(publicInkPath);

const icon = await containOnCanvas(wordmark, 1024, 1024, 0.86);
await sharp(icon).toFile(iconPath);
await sharp(icon).toFile(publicIconPath);

// Tall full-bleed canvas (iPhone aspect), not a square. Aspect-fill covers the
// screen, so there is no letterboxed rectangle. Wordmark is 70% of the width.
const SPLASH_WIDTH = 1290;
const SPLASH_HEIGHT = 2796;
const SPLASH_WORDMARK_RATIO = 0.7;
const trimmed = await trimmedWordmark(wordmark);
const fitted = await sharp(trimmed)
  .resize({
    width: Math.round(SPLASH_WIDTH * SPLASH_WORDMARK_RATIO),
    fit: "inside",
  })
  .png()
  .toBuffer();
const splash = await sharp({
  create: {
    width: SPLASH_WIDTH,
    height: SPLASH_HEIGHT,
    channels: 4,
    background: BLACK,
  },
})
  .composite([{ input: fitted, gravity: "center" }])
  .flatten({ background: "#000000" })
  .png()
  .toBuffer();
const splashMeta = await sharp(splash).metadata();
if (splashMeta.width >= splashMeta.height) {
  throw new Error("Splash canvas must be tall and full-bleed, not a square");
}
await sharp(splash).toFile(splashPath);

const splashDir = path.join(
  root,
  "ios/App/App/Assets.xcassets/Splash.imageset",
);
const splashNames = [
  "Default@1x~universal~anyany.png",
  "Default@2x~universal~anyany.png",
  "Default@3x~universal~anyany.png",
  "Default@1x~universal~anyany-dark.png",
  "Default@2x~universal~anyany-dark.png",
  "Default@3x~universal~anyany-dark.png",
];

for (const name of splashNames) {
  await copyFile(splashPath, path.join(splashDir, name));
}

for (const name of [
  "splash-2732x2732.png",
  "splash-2732x2732-1.png",
  "splash-2732x2732-2.png",
]) {
  await rm(path.join(splashDir, name), { force: true });
}

await copyFile(
  iconPath,
  path.join(root, "ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png"),
);

console.log(`Wrote ${publicLogoPath}`);
console.log(`Wrote ${publicInkPath}`);
console.log(`Wrote ${iconPath}`);
console.log(
  `Wrote ${splashPath} (${splashMeta.width}x${splashMeta.height} full-bleed, wordmark ${SPLASH_WORDMARK_RATIO} of width)`,
);
