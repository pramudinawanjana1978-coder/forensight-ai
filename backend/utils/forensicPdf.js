function pdfText(value) {
  return String(value).normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "?").replace(/[\\()]/g, "\\$&");
}

module.exports = function forensicPdf(lines) {
  const rows = lines.flatMap(line => String(line).match(/.{1,88}/gu) || [""]);
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  const pages = [];
  for (let offset = 0; offset < rows.length; offset += 50) {
    const content = [
      "BT /F1 19 Tf 48 790 Td (ForenSight AI - Forensic Report) Tj ET",
      "BT /F1 10 Tf 13 TL 48 760 Td",
      ...rows.slice(offset, offset + 50).map(row => `(${pdfText(row)}) Tj T*`),
      `ET BT /F1 9 Tf 48 60 Td (Page ${pages.length + 1}) Tj ET`,
    ].join("\n");
    const pageId = objects.length + 1;
    pages.push(pageId);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageId + 1} 0 R >>`);
    objects.push(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`);
  }
  objects[1] = `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map(id => `${id} 0 R`).join(" ")}] >>`;
  let output = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(output.length);
    output += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const start = output.length;
  output += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) output += `${String(offset).padStart(10, "0")} 00000 n \n`;
  output += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(output);
};
