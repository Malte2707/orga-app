// Notensysteme und Berechnung des Endnoten-Vorschlags.
//  - 'notes'  (Mittelstufe): 1–6 mit Tendenzen; 1+ = 0,7 · 1 = 1,0 · 1− = 1,3 usw.
//  - 'points' (Oberstufe):   0–15 Punkte

export const NOTE_LABELS = ['1+', '1', '1-', '2+', '2', '2-', '3+', '3', '3-', '4+', '4', '4-', '5+', '5', '5-', '6'];
export const POINT_VALUES = Array.from({ length: 16 }, (_, i) => 15 - i);

export function noteToNum(label) {
  const base = parseInt(label, 10);
  if (label.endsWith('+')) return Math.round((base - 0.3) * 10) / 10;
  if (label.endsWith('-')) return Math.round((base + 0.3) * 10) / 10;
  return base;
}

/** Wandelt eine Eingabe in einen gültigen Notenwert um oder liefert null. */
export function parseGrade(scale, input) {
  const s = String(input ?? '').trim().replace(/[–−]/g, '-').replace(/\s+/g, '');
  if (!s) return null;
  if (scale === 'points') {
    if (!/^\d{1,2}$/.test(s)) return null;
    const n = Number(s);
    return n >= 0 && n <= 15 ? n : null;
  }
  return NOTE_LABELS.includes(s) ? s : null;
}

export function toNum(scale, value) {
  if (value == null || value === '') return null;
  return scale === 'points' ? Number(value) : noteToNum(String(value));
}

/** Anzeige: Minus als echtes Minuszeichen. */
export function showGrade(scale, value) {
  if (value == null || value === '') return '–';
  return scale === 'points' ? String(value) : String(value).replace('-', '−');
}

export function gradeOptions(scale) {
  return scale === 'points' ? POINT_VALUES.map(String) : NOTE_LABELS;
}

/** Nächstgelegene Note mit Tendenz zu einem Durchschnitt. */
export function nearestNoteLabel(n) {
  let best = NOTE_LABELS[0];
  let bestD = Infinity;
  for (const l of NOTE_LABELS) {
    const d = Math.abs(noteToNum(l) - n);
    if (d < bestD - 1e-9) { best = l; bestD = d; }
  }
  return best;
}

/** Gerundeter Vorschlag als Notenwert der Skala. */
export function roundSuggestion(scale, n) {
  if (n == null) return null;
  if (scale === 'points') return Math.min(15, Math.max(0, Math.floor(n + 0.5)));
  return nearestNoteLabel(n);
}

/** Welche Einzelnoten zählen für ein Quartal? */
export function gradesForTerm(course, grades, term) {
  return grades.filter((g) => (course.cumulative ? (g.term ?? 1) <= term : (g.term ?? 1) === term));
}

/** Durchschnitt je Kategorie: Map(categoryId → {avg, count}). */
export function categoryAverages(course, grades) {
  const out = new Map();
  for (const cat of course.categories ?? []) {
    const vals = grades.filter((g) => g.categoryId === cat.id).map((g) => toNum(course.gradeScale, g.value)).filter((v) => v != null);
    out.set(cat.id, { avg: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null, count: vals.length });
  }
  return out;
}

/**
 * Gewichteter Vorschlag. Kategorien ohne Noten werden ausgelassen, die übrigen Gewichte
 * werden auf 100 % hochgerechnet.
 */
export function weightedSuggestion(course, grades) {
  const avgs = categoryAverages(course, grades);
  let sum = 0;
  let wsum = 0;
  for (const cat of course.categories ?? []) {
    const a = avgs.get(cat.id);
    const w = Number(cat.weight) || 0;
    if (a?.avg != null && w > 0) { sum += a.avg * w; wsum += w; }
  }
  return wsum > 0 ? sum / wsum : null;
}

export function formatAvg(scale, n) {
  if (n == null) return '–';
  const digits = scale === 'points' ? 1 : 2;
  return n.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function defaultCategories(level) {
  return level === 'SII'
    ? [{ name: 'Klausuren', weight: 50 }, { name: 'Mündlich / Mitarbeit', weight: 50 }]
    : [{ name: 'Mündlich / Mitarbeit', weight: 60 }, { name: 'Schriftlich', weight: 40 }];
}
