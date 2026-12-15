import { md5, sha1 } from "@noble/hashes/legacy.js";
import { sha256, sha512 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { words } from "./words.ts";
import {
  doubleExtension,
  executableMetadata,
  headerHex,
  zipMetadata,
} from "./file-inspection.ts";

type Kind = [string, string, string];
export function kind(b: Uint8Array): Kind {
  const header = bytesToHex(b.subarray(0, 16));
  const types: Record<string, Kind> = {
    "7f454c46": ["ELF binary", "application/x-executable", "elf so bin"],
    "4d5a": [
      "DOS or Windows binary",
      "application/x-msdownload",
      "exe dll sys scr com",
    ],
    "25504446": ["PDF document", "application/pdf", "pdf"],
    "89504e470d0a1a0a": ["PNG image", "image/png", "png"],
    ffd8ff: ["JPEG image", "image/jpeg", "jpg jpeg jfif"],
    "47494638": ["GIF image", "image/gif", "gif"],
    "504b0304": [
      "ZIP container",
      "application/zip",
      "zip docx xlsx pptx jar apk odt epub",
    ],
    "504b0506": ["Empty ZIP archive", "application/zip", "zip"],
    "526172211a07": ["RAR archive", "application/vnd.rar", "rar"],
    "377abcaf271c": ["7-Zip archive", "application/x-7z-compressed", "7z"],
    "1f8b08": ["Gzip archive", "application/gzip", "gz tgz"],
    "494433": ["MP3 audio with ID3", "audio/mpeg", "mp3"],
    d0cf11e0a1b11ae1: [
      "Compound document",
      "application/x-ole-storage",
      "doc xls ppt msi",
    ],
    "0061736d": ["WebAssembly", "application/wasm", "wasm"],
    "53514c69746520666f726d6174203300": [
      "SQLite database",
      "application/vnd.sqlite3",
      "db sqlite sqlite3",
    ],
  };
  for (const [sig, desc] of Object.entries(types))
    if (header.startsWith(sig)) return desc;
  if (header.startsWith("52494646") && header.slice(16, 24) === "57454250")
    return ["WebP image", "image/webp", "webp"];
  if (header.slice(8, 16) === "66747970")
    return ["ISO media container", "video/mp4", "mp4 mov m4a heic avif m4v"];
  if (!b.length) return ["Empty file", "No content", ""];
  try {
    const s = new TextDecoder("utf-8", { fatal: true }).decode(b, {
      stream: true,
    });
    if (!/[\x00-\x08\x0e-\x1f]/.test(s))
      return ["Possible UTF-8 text", "text/plain", ""];
  } catch {}
  return ["Unrecognized data", "application/octet-stream", ""];
}
export function human(digest: Uint8Array) {
  const result: number[] = [0, 0, 0, 0];
  digest.forEach((byte, i) => {
    result[Math.floor((i * 4) / digest.length)] ^= byte;
  });
  return result.map((index) => words[index]).join("-");
}
export async function fingerprint(
  file: File,
  onProgress: (n: number) => void,
  aborted = () => false,
) {
  const sha = sha256.create(),
    weak = md5.create(),
    shaLegacy = sha1.create(),
    wide = sha512.create();
  const counts = new Uint32Array(256),
    step = 512 * 1024;
  let prefix: Uint8Array = new Uint8Array(0);
  const markers = new Set<string>();
  let carry = "";
  for (let offset = 0; offset < file.size; offset += step) {
    if (aborted()) throw Error("Cancelled");
    const data = new Uint8Array(
      await file.slice(offset, offset + step).arrayBuffer(),
    );
    if (!offset) prefix = data.slice(0, 512);
    sha.update(data);
    weak.update(data);
    shaLegacy.update(data);
    wide.update(data);
    for (let i = 0; i < data.length; i++) counts[data[i]]++;
    if (offset < 5 * 1024 * 1024) {
      const part = carry + new TextDecoder().decode(data).toLowerCase();
      for (const marker of [
        "powershell.exe",
        "cmd.exe",
        "/javascript",
        "/openaction",
        "<script",
        "wscript.shell",
        "autoopen",
      ]) {
        if (part.includes(marker)) markers.add(marker);
      }
      carry = part.slice(-32);
    }
    onProgress(
      Math.round((Math.min(file.size, offset + step) * 100) / file.size),
    );
  }
  let entropy = 0;
  for (const n of counts)
    if (n) {
      const p = n / file.size;
      entropy -= p * Math.log2(p);
    }
  const hash = sha.digest(),
    [label, mime, exts] = kind(prefix);
  const extension = file.name.includes(".")
    ? file.name.split(".").pop()?.toLowerCase() || ""
    : "";
  if (aborted()) throw Error("Cancelled");
  const metadata = {
    ...(await executableMetadata(file, prefix)),
    ...(mime === "application/zip" ? await zipMetadata(file) : {}),
  };
  if (aborted()) throw Error("Cancelled");
  return {
    "File name": file.name,
    Size: file.size.toLocaleString() + " bytes",
    "Detected type": label,
    "Inferred MIME type": mime,
    "Declared MIME type": file.type || "Unspecified",
    Extension: extension || "None",
    "Extension check":
      !exts || !extension
        ? "Inconclusive"
        : exts.split(" ").includes(extension)
          ? "Consistent with signature"
          : "Different from expected type",
    "Double extension": doubleExtension(file.name),
    ...metadata,
    "Header hex (first 64 bytes)": headerHex(prefix),
    "Magic bytes":
      bytesToHex(prefix.slice(0, 12)).toUpperCase().match(/../g)?.join(" ") ||
      "Empty",
    "SHA-256": bytesToHex(hash),
    MD5: bytesToHex(weak.digest()),
    "Humanhash (SHA-256)": human(hash),
    "SHA-1": bytesToHex(shaLegacy.digest()),
    "SHA-512": bytesToHex(wide.digest()),
    Entropy: entropy.toFixed(3) + " / 8 bits per byte",
    "String indicators (first 5 MB)":
      [...markers].join(", ") || "No matching strings",
    "Last modified": new Date(file.lastModified).toLocaleString(),
  };
}
