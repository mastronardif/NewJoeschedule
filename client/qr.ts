// Draws a QR code as an SVG, one path for all the dark squares, so it stays sharp at any size.
import qrcode from "qrcode-generator";

const SVG = "http://www.w3.org/2000/svg";
// The blank border around the code, in squares. Phone cameras need it to find the code.
const QUIET = 4;

export function qrCode(text: string, label: string) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const count = qr.getModuleCount();
  const size = count + QUIET * 2;

  let squares = "";
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.isDark(row, col)) squares += `M${col + QUIET} ${row + QUIET}h1v1h-1z`;
    }
  }

  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", label);
  svg.setAttribute("shape-rendering", "crispEdges");
  const background = document.createElementNS(SVG, "rect");
  background.setAttribute("width", String(size));
  background.setAttribute("height", String(size));
  background.setAttribute("fill", "#fff");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", squares);
  path.setAttribute("fill", "#000");
  svg.append(background, path);
  return svg;
}
