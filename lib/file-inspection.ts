// Bounded static reads only. No executable loading or archive extraction.
const hex = (n: number) => n.toString(16).padStart(2, "0").toUpperCase();
const machineNames: Record<number, string> = {
  3: "x86",
  8: "MIPS",
  40: "ARM",
  62: "x86-64",
  183: "AArch64",
  243: "RISC-V",
};
const peMachines: Record<number, string> = {
  0x14c: "x86",
  0x8664: "x86-64",
  0x1c4: "ARM",
  0xaa64: "ARM64",
};
export function headerHex(bytes: Uint8Array) {
  const rows: string[] = [];
  for (let offset = 0; offset < Math.min(bytes.length, 64); offset += 16) {
    const part = bytes.subarray(offset, offset + 16);
    rows.push(
      offset.toString(16).padStart(4, "0") +
        "  " +
        Array.from(part, hex).join(" "),
    );
  }
  return rows.join("\n") || "Empty file";
}
export function doubleExtension(name: string) {
  return /\.(pdf|docx?|xlsx?|pptx?|jpg|jpeg|png|txt|zip)\.(exe|scr|com|bat|cmd|js|vbs|ps1|msi|apk|elf)$/i.test(
    name,
  )
    ? "Document-like extension followed by an executable/script extension"
    : "No matching double-extension pattern";
}
export async function executableMetadata(file: File, prefix: Uint8Array) {
  const rows: Record<string, string> = {};
  const view = new DataView(
    prefix.buffer,
    prefix.byteOffset,
    prefix.byteLength,
  );
  if (
    prefix.length >= 4 &&
    prefix[0] === 0x7f &&
    prefix[1] === 0x45 &&
    prefix[2] === 0x4c &&
    prefix[3] === 0x46
  ) {
    if (
      prefix.length < 20 ||
      ![1, 2].includes(prefix[4]) ||
      ![1, 2].includes(prefix[5])
    )
      return { "ELF header": "Incomplete or invalid" };
    rows["ELF class"] = prefix[4] === 1 ? "32-bit" : "64-bit";
    rows["Byte order"] = prefix[5] === 1 ? "Little-endian" : "Big-endian";
    const machine = view.getUint16(18, prefix[5] === 1);
    rows.Architecture = machineNames[machine] || "Machine " + machine;
    return rows;
  }
  if (prefix.length >= 64 && prefix[0] === 0x4d && prefix[1] === 0x5a) {
    const offset = view.getUint32(60, true);
    if (offset < 64 || offset > file.size - 24 || offset > 1024 * 1024)
      return { "PE header": "Not confirmed within inspection limits" };
    const header = new Uint8Array(
      await file.slice(offset, offset + 24).arrayBuffer(),
    );
    if (
      header.length !== 24 ||
      header[0] !== 0x50 ||
      header[1] !== 0x45 ||
      header[2] ||
      header[3]
    )
      return { "PE header": "Signature not confirmed" };
    const pe = new DataView(
      header.buffer,
      header.byteOffset,
      header.byteLength,
    );
    const machine = pe.getUint16(4, true);
    return {
      "PE header": "Signature present",
      Architecture: peMachines[machine] || "Machine 0x" + machine.toString(16),
      "PE sections": String(pe.getUint16(6, true)),
    };
  }
  return rows;
}
export async function zipMetadata(file: File) {
  const unavailable = {
    "ZIP inventory": "Unavailable or outside inspection limits",
  };
  const start = Math.max(0, file.size - 65557);
  const tail = new Uint8Array(await file.slice(start).arrayBuffer());
  const v = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let end = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (
      v.getUint32(i, true) === 0x06054b50 &&
      i + 22 + v.getUint16(i + 20, true) === tail.length
    ) {
      end = i;
      break;
    }
  }
  if (
    end < 0 ||
    v.getUint16(end + 4, true) !== 0 ||
    v.getUint16(end + 6, true) !== 0
  )
    return unavailable;
  const count = v.getUint16(end + 10, true),
    size = v.getUint32(end + 12, true),
    offset = v.getUint32(end + 16, true);
  if (
    count === 65535 ||
    count !== v.getUint16(end + 8, true) ||
    size > 1024 * 1024 ||
    offset + size > start + end
  )
    return unavailable;
  const dir = new Uint8Array(
    await file.slice(offset, offset + size).arrayBuffer(),
  );
  const d = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  let pos = 0,
    seen = 0,
    unsafe = 0,
    executables = 0;
  const decoder = new TextDecoder();
  while (seen < Math.min(count, 200)) {
    if (pos + 46 > dir.length || d.getUint32(pos, true) !== 0x02014b50)
      return unavailable;
    const n = d.getUint16(pos + 28, true),
      extra = d.getUint16(pos + 30, true),
      comment = d.getUint16(pos + 32, true);
    if (pos + 46 + n + extra + comment > dir.length) return unavailable;
    const name = decoder
      .decode(dir.subarray(pos + 46, pos + 46 + n))
      .replace(/\\/g, "/");
    if (
      name.startsWith("/") ||
      /^[A-Za-z]:/.test(name) ||
      name.split("/").includes("..")
    )
      unsafe++;
    if (/\.(exe|dll|scr|com|bat|cmd|js|vbs|ps1|elf|apk)$/i.test(name))
      executables++;
    seen++;
    pos += 46 + n + extra + comment;
  }
  if (seen === count && pos !== dir.length) return unavailable;
  return {
    "ZIP entries (declared)": String(count),
    "ZIP entries inspected": String(seen),
    "ZIP path warnings": String(unsafe),
    "ZIP executable/script names": String(executables),
  };
}
