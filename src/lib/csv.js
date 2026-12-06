// Minimal CSV reader used by the question import so large files are not limited
// by the AI extraction step. Supports quoted fields, escaped quotes, CRLF and
// comma / semicolon / tab delimiters.

const normalizeKey = (key) =>
  (key || "")
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

const detectDelimiter = (headerLine) => {
  const candidates = [",", ";", "\t"];
  let best = ",";
  let bestCount = -1;
  for (const delimiter of candidates) {
    const count = headerLine.split(delimiter).length;
    if (count > bestCount) {
      bestCount = count;
      best = delimiter;
    }
  }
  return best;
};

const splitRows = (text, delimiter) => {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
};

export const parseCsv = (text) => {
  const firstLine = (text || "").split("\n")[0] || "";
  const delimiter = detectDelimiter(firstLine);
  const rows = splitRows(text || "", delimiter).filter((cells) => cells.some((cell) => cell.trim() !== ""));
  if (rows.length < 2) return [];

  const headers = rows[0].map(normalizeKey);

  return rows.slice(1).map((cells) => {
    const item = {};
    headers.forEach((header, index) => {
      if (!header) return;
      item[header] = (cells[index] || "").trim();
    });
    return item;
  });
};