// Einlesen von Kurslisten. Datensparsam: gespeichert wird nur „Vorname“ bzw. „Vorname N.“.

/**
 * Kürzt einen Namen auf Vorname + Initial des Nachnamens.
 * "Müller, Anna" → "Anna M." · "Anna Müller" → "Anna M." · "Anna Lena Müller" → "Anna Lena M." · "Anna" → "Anna"
 */
export function shortenName(input) {
  let s = String(input ?? '').trim().replace(/\s+/g, ' ');
  if (!s) return '';
  let first;
  let last;
  if (s.includes(',')) {
    const [l, f] = s.split(',').map((x) => x.trim());
    first = f;
    last = l;
  } else {
    const parts = s.split(' ');
    if (parts.length === 1) return parts[0];
    // Schon gekürzt („Anna M.“)?
    if (/^\p{L}\.$/u.test(parts.at(-1))) return s;
    last = parts.pop();
    first = parts.join(' ');
  }
  if (!first) return last ?? '';
  if (!last) return first;
  return `${first} ${last.charAt(0).toUpperCase()}.`;
}

/** Eine Person pro Zeile. */
export function parseNameList(text, { shorten = true } = {}) {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(\d+[.)]|[-*•])\s*/, '').trim())
    .filter(Boolean)
    .map((l) => (shorten ? shortenName(l) : l.replace(/\s+/g, ' ')))
    .filter(Boolean);
}

function splitCsvLine(line, sep) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

/**
 * CSV-Import (Trennzeichen ; , oder Tab). Erkennt Spalten „Vorname“/„Nachname“ bzw. „Name“.
 * Alle übrigen Spalten (Geburtsdatum, Adresse …) werden bewusst verworfen.
 */
export function parseCsv(text, { shorten = true } = {}) {
  const lines = String(text ?? '').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const sep = [';', '\t', ','].map((s) => [s, lines[0].split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const head = splitCsvLine(lines[0], sep).map((h) => h.toLowerCase());
  const iFirst = head.findIndex((h) => /^(vorname|rufname|first ?name|given ?name)$/.test(h));
  const iLast = head.findIndex((h) => /^(nachname|familienname|last ?name|surname|family ?name)$/.test(h));
  const iName = head.findIndex((h) => /^(name|schüler\*?in|schueler|schüler)$/.test(h));
  const hasHeader = iFirst >= 0 || iLast >= 0 || iName >= 0;
  const rows = (hasHeader ? lines.slice(1) : lines).map((l) => splitCsvLine(l, sep));
  return rows
    .map((r) => {
      if (iFirst >= 0) {
        const first = r[iFirst] ?? '';
        const last = iLast >= 0 ? r[iLast] ?? '' : '';
        if (!last) return first;
        return shorten ? `${first} ${last.charAt(0).toUpperCase()}.` : `${first} ${last}`;
      }
      const v = iName >= 0 ? r[iName] : r[0];
      return shorten ? shortenName(v) : (v ?? '').trim();
    })
    .map((n) => n.trim())
    .filter(Boolean);
}
