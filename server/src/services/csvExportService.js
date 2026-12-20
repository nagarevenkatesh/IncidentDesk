import { evaluateSla } from './slaService.js';

export const CSV_EXPORT_LIMIT = 5000;
export const CSV_EXPORT_COLUMNS = ['Reference', 'Title', 'Category', 'Priority', 'Status', 'Reporter', 'Assignee', 'Created at (UTC)', 'Updated at (UTC)', 'SLA deadline (UTC)', 'SLA status', 'Resolved at (UTC)'];

export function escapeCsvCell(value) {
  let text = value == null ? '' : String(value);
  let index = 0;
  while (index < text.length) {
    const code = text.codePointAt(index);
    const character = String.fromCodePoint(code);
    if (!/\s/u.test(character) && code > 0x1f && (code < 0x7f || code > 0x9f)) break;
    index += character.length;
  }
  if ('=+-@'.includes(text[index] ?? '\0')) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function personName(person) { return person?.name ?? ''; }
function utc(value) { return value ? new Date(value).toISOString() : ''; }

export function createIncidentCsv(incidents, now = new Date()) {
  const lines = [CSV_EXPORT_COLUMNS.map(escapeCsvCell).join(',')];
  for (const incident of incidents) {
    const sla = evaluateSla(incident, now);
    const fields = [incident.referenceNumber, incident.title, incident.category, incident.priority, incident.status, personName(incident.reportedBy), personName(incident.assignedTo), utc(incident.createdAt), utc(incident.updatedAt), utc(sla.dueAt), sla.status ?? '', utc(incident.resolvedAt)];
    lines.push(fields.map(escapeCsvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}
