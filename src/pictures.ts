// Works out a picture's type from its first bytes, so a file can't pretend to be a picture
// by its name or by the type the browser reports.
export function pictureType(data: Buffer) {
  const startsWith = (bytes: number[], offset = 0) => bytes.every((byte, i) => data[offset + i] === byte);
  const text = (start: number, end: number) => data.subarray(start, end).toString("latin1");

  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (/^GIF8[79]a$/.test(text(0, 6))) return "image/gif";
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "image/webp";
  return null;
}
