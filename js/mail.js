// „Mail → Orga“ (ohne Oberfläche): Angaben einer Mail aus Apple Mail übernehmen.
//
// Die App kann Apple Mail nicht auslesen. Ein Kurzbefehl am Mac liest die ausgewählte Mail und öffnet
//   …/orga-app/#/erfassen?titel=…&von=…&datum=JJJJ-MM-TT&link=message://%3c…%3e
// (der Teil nach # verlässt das Gerät nicht). Dieselbe Adresse liegt in der Zwischenablage und kann
// in der App eingefügt werden, falls sie sich im Browser statt in der installierten App öffnet.
//
// Gespeichert wird nur { subject, from, date, link } am Datensatz (Aufgabe, Frist oder Notiz) – nie der Mailtext.

const MAX = 300;

/** Nur Links, die Apple Mail selbst öffnet: message://%3c<Message-ID>%3e bzw. message:<…> */
export function safeMailLink(input) {
  const s = String(input ?? '').trim();
  if (!s || s.length > 1000 || /[\s"'<>\\]/.test(s)) return null;
  return /^message:(\/\/)?(%3c|%3C)[^?#]+(%3e|%3E)$/.test(s) ? s : null;
}

const clean = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX);

/** „Max Muster <max@schule.de>“ → „Max Muster“; nur Adresse → Adresse */
export function senderName(from) {
  const s = clean(from);
  const m = /^"?([^"<]*?)"?\s*<[^>]+>$/.exec(s);
  return (m && m[1].trim()) || s.replace(/^<|>$/g, '');
}

/** Angaben aus URLSearchParams (Hash der Adresse). Liefert null, wenn weder Betreff noch Link da sind. */
export function mailFromParams(q) {
  const subject = clean(q.get('titel') ?? q.get('betreff'));
  const link = safeMailLink(q.get('link'));
  if (!subject && !link) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(q.get('datum') ?? '') ? q.get('datum') : null;
  return { subject: subject || '(ohne Betreff)', from: clean(q.get('von')), date, link };
}

/** Eingefügter Text: die vom Kurzbefehl kopierte Adresse (…#/erfassen?…). */
export function mailFromPasted(text) {
  const s = String(text ?? '').trim();
  const i = s.indexOf('#/erfassen?');
  if (i < 0) return null;
  return mailFromParams(new URLSearchParams(s.slice(i + '#/erfassen?'.length)));
}

/** Vorschlag für den Titel einer Aufgabe/Frist bzw. den Text einer Notiz. */
export function mailTitle(mail) {
  return mail.subject.replace(/^((re|aw|wg|fw|fwd)\s*:\s*)+/i, '').trim() || mail.subject;
}

export function mailNoteText(mail) {
  const who = mail.from ? senderName(mail.from) : '';
  return `Mail${who ? ` von ${who}` : ''}: ${mailTitle(mail)}`;
}

/** Was am Datensatz gespeichert wird. */
export function mailRef(mail) {
  return { subject: mail.subject, from: mail.from ? senderName(mail.from) : '', date: mail.date ?? null, link: safeMailLink(mail.link) };
}
