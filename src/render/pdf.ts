// "Download PDF": a print button. The browser's print dialog saves the page as a PDF; print.css lays it out.
import { esc } from "./common.ts";

/** A safe file name for the saved PDF: lowercase words joined by dashes, no extension. */
export function pdfFileName(...parts: Array<string | number | null | undefined>): string {
  const name = parts
    .filter((p) => p !== null && p !== undefined && String(p).trim() !== "")
    .join(" ")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  return name || "the-year-i-meant-to-read";
}

/** The button and its hint. src/client/pdf.ts wires every [data-pdf] button on the page. */
export function pdfButton(file: string): string {
  return `<div class="pdf-dl"><button class="btn ghost small" type="button" data-pdf="${esc(pdfFileName(file))}">Download PDF</button><span class="muted small pdf-hint">Choose 'Save as PDF' in the print dialog.</span></div>`;
}
