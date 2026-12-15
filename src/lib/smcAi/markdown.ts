/**
 * Minimal, safe markdown-ish parser for SMC AI replies (v5).
 * Study answers and routines come back with headings, bold, lists
 * and tables; this parses them into blocks/tokens that React renders
 * as elements — never raw HTML, so no XSS from model output.
 */

export type MdBlock =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'code'; text: string };

export type MdInline = { text: string; bold?: boolean; italic?: boolean; code?: boolean };

const splitRow = (line: string): string[] =>
  line.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());

const isTableSeparator = (line: string): boolean =>
  /^\s*\|?[\s:|-]+\|?\s*$/.test(line) && line.includes('-');

export function parseMarkdownBlocks(raw: string): MdBlock[] {
  const lines = String(raw || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: MdBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) { i++; continue; }

    // Fenced code (notice boxes etc.) — keep verbatim.
    if (trimmed.startsWith('```')) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) buf.push(lines[i++]);
      i++; // closing fence
      blocks.push({ type: 'code', text: buf.join('\n') });
      continue;
    }

    const heading = trimmed.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2].trim() });
      i++;
      continue;
    }

    // Table: header row + separator row + body rows.
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitRow(trimmed);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim()) {
        const cells = splitRow(lines[i]);
        while (cells.length < headers.length) cells.push('');
        rows.push(cells.slice(0, headers.length));
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Lists (bulleted or numbered), consecutive lines grouped.
    const bullet = trimmed.match(/^[-*•]\s+(.*)$/);
    const numbered = trimmed.match(/^\d{1,2}[.)]\s+(.*)$/);
    if (bullet || numbered) {
      const ordered = !!numbered;
      const items: string[] = [];
      while (i < lines.length) {
        const t = lines[i].trim();
        const b = t.match(/^[-*•]\s+(.*)$/);
        const n = t.match(/^\d{1,2}[.)]\s+(.*)$/);
        const m = ordered ? n : b;
        if (!m) break;
        items.push(m[1].trim());
        i++;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }

    // Paragraph: gather until blank line or a block starter.
    const buf = [trimmed];
    i++;
    while (i < lines.length) {
      const t = lines[i].trim();
      if (!t || t.startsWith('```') || /^#{1,4}\s/.test(t) || /^[-*•]\s/.test(t) || /^\d{1,2}[.)]\s/.test(t)) break;
      if (t.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) break;
      buf.push(t);
      i++;
    }
    blocks.push({ type: 'paragraph', text: buf.join('\n') });
  }
  return blocks;
}

/** Inline **bold**, *italic* and `code` — everything else literal. */
export function parseInline(text: string): MdInline[] {
  const out: MdInline[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    const tok = m[0];
    if (tok.startsWith('**')) out.push({ text: tok.slice(2, -2), bold: true });
    else if (tok.startsWith('`')) out.push({ text: tok.slice(1, -1), code: true });
    else out.push({ text: tok.slice(1, -1), italic: true });
    last = m.index + tok.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out.length ? out : [{ text }];
}
