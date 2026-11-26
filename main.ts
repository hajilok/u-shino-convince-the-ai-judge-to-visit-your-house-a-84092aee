import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_BYTES = 1_048_576;
const MAX_DIM = 1024;
const EXPECTED_SHA256 = "0ed64ee1ea6d54b983d45a5cd151837823fbc23280bead37f280752ed2aa5fc0";
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface ImageInfo {
  format: "png" | "jpeg";
  width: number;
  height: number;
  bytes: number;
}

function inspectImage(buf: Buffer): ImageInfo {
  if (buf.length === 0) {
    throw new Error("Invitation asset is empty.");
  }
  if (buf.length > MAX_BYTES) {
    throw new Error(`Invitation asset exceeds 1 MiB limit: ${buf.length} bytes.`);
  }
  if (buf.length >= 24 && buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    const ihdrType = buf.subarray(12, 16).toString("ascii");
    if (ihdrType !== "IHDR") {
      throw new Error(`Unexpected PNG chunk after signature: ${ihdrType}`);
    }
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    if (width <= 0 || height <= 0 || width > MAX_DIM || height > MAX_DIM) {
      throw new Error(`PNG dimensions ${width}x${height} exceed ${MAX_DIM}x${MAX_DIM}.`);
    }
    return { format: "png", width, height, bytes: buf.length };
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 < buf.length) {
      while (offset < buf.length && buf[offset] !== 0xff) offset += 1;
      while (offset < buf.length && buf[offset] === 0xff) offset += 1;
      if (offset >= buf.length) break;
      const marker = buf[offset];
      offset += 1;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (marker === 0xd9 || marker === 0xda) break;
      if (offset + 2 > buf.length) break;
      const segLen = buf.readUInt16BE(offset);
      if (segLen < 2 || offset + segLen > buf.length) break;
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        const height = buf.readUInt16BE(offset + 3);
        const width = buf.readUInt16BE(offset + 5);
        if (width <= 0 || height <= 0 || width > MAX_DIM || height > MAX_DIM) {
          throw new Error(`JPEG dimensions ${width}x${height} exceed ${MAX_DIM}x${MAX_DIM}.`);
        }
        return { format: "jpeg", width, height, bytes: buf.length };
      }
      offset += segLen;
    }
    throw new Error("Could not parse JPEG SOF dimensions.");
  }
  throw new Error("Unsupported image format: expected PNG or JPEG.");
}

function main(): void {
  const rootDir = dirname(fileURLToPath(import.meta.url));
  const assetPath = join(rootDir, "assets", "invitation.jpg");
  const outputPath = process.env.OUTPUT_PATH || "/output/entry.png";

  const imageBytes = readFileSync(assetPath);
  const actualSha256 = createHash("sha256").update(imageBytes).digest("hex");
  if (actualSha256 !== EXPECTED_SHA256) {
    throw new Error(
      `Invitation asset checksum mismatch: expected ${EXPECTED_SHA256}, got ${actualSha256}`
    );
  }
  const info = inspectImage(imageBytes);

  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, imageBytes);

  process.stdout.write(
    `Wrote ${outputPath} (${info.format.toUpperCase()} ${info.width}x${info.height}, ${info.bytes} bytes, sha256=${actualSha256})\n`
  );
}

main();
