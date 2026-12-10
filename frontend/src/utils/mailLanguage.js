// Turns the bilingual (PL ----- EN) invoice email templates into a single language.
// Template shape: subject "PL / EN"; body "<PL>\n\n-----\n<EN>\n\n<PL closing> / Best regards,\n<footer>".
export function toSingleLanguageEmail(subject, body, lang) {
  if (lang !== 'pl' && lang !== 'en') return { subject, body };
  const [plSubject, enSubject] = String(subject).split(' / ');
  const [plPart, enPart = ''] = String(body).split(/\n\n-{4,}\n/);
  const closing = enPart.match(/\n\n([^\n]*?) \/ Best regards,\n([\s\S]*)$/);
  if (!enSubject || !enPart || !closing) return { subject, body }; // not a bilingual template: send as is
  const footer = closing[2];
  if (lang === 'pl') {
    return {
      subject: plSubject,
      body: `${plPart}\n\n${closing[1]},\n${footer.replace('THIS EMAIL HAS BEEN SENT AUTOMATICALLY. PLEASE DO NOT REPLY.', 'WIADOMOŚĆ WYSŁANA AUTOMATYCZNIE. PROSIMY NIE ODPOWIADAĆ.')}`
    };
  }
  return { subject: enSubject, body: `${enPart.slice(0, closing.index)}\n\nBest regards,\n${footer}` };
}
