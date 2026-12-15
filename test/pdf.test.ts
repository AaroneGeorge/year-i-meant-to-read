import { describe, expect, it } from "vitest";
import { pdfButton, pdfFileName } from "../src/render/pdf.ts";

describe("Download PDF", () => {
  it("makes a safe file name", () => {
    expect(pdfFileName("The Year I Meant to Read keepsake", "0042")).toBe("the-year-i-meant-to-read-keepsake-0042");
    expect(pdfFileName("Café  <b>notes</b>!")).toBe("cafe-b-notes-b");
    expect(pdfFileName("", null, undefined)).toBe("the-year-i-meant-to-read");
    expect(pdfFileName("x".repeat(200)).length).toBeLessThanOrEqual(80);
  });
  it("renders a labelled print button with its hint", () => {
    const html = pdfButton("the year i meant to read recap");
    expect(html).toContain('data-pdf="the-year-i-meant-to-read-recap"');
    expect(html).toContain(">Download PDF</button>");
    expect(html).toContain("Save as PDF");
  });
});
