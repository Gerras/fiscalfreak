/** Build a one-page fictional statement with a readable text stream and cross-reference table. */
export function statementPdf(text: string) {
  const literal = text.replace(/[()\\]/g, "\\$&");
  const stream = `BT /F1 10 Tf 40 720 Td (${literal}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  const count = objects.length + 1;
  const start = pdf.length;
  pdf += `xref\n0 ${count}\n0000000000 65535 f \n${offsets.join("")}`;
  pdf += `trailer\n<< /Root 1 0 R /Size ${count} >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(pdf, "ascii");
}
