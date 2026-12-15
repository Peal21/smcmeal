import { parseMarkdownBlocks, parseInline } from '@/lib/smcAi/markdown';

/**
 * Safe renderer for SMC AI replies: headings, bold/italic/code,
 * lists and tables (study routines) as React elements only —
 * model output is never injected as raw HTML.
 */
function Inline({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((tok, i) =>
        tok.bold ? <strong key={i} className="font-bold">{tok.text}</strong>
        : tok.code ? <code key={i} className="rounded bg-sky-500/15 px-1 py-0.5 font-mono text-[0.85em]">{tok.text}</code>
        : tok.italic ? <em key={i}>{tok.text}</em>
        : <span key={i}>{tok.text}</span>,
      )}
    </>
  );
}

export default function AiMarkdown({ text }: { text: string }) {
  const blocks = parseMarkdownBlocks(text);
  return (
    <div className="space-y-1.5">
      {blocks.map((b, i) => {
        switch (b.type) {
          case 'heading':
            return (
              <p key={i} className={`font-bold ${b.level <= 2 ? 'pt-1 text-[15px]' : 'text-sm'}`}>
                <Inline text={b.text} />
              </p>
            );
          case 'list': {
            const Tag = b.ordered ? 'ol' : 'ul';
            return (
              <Tag key={i} className={`space-y-0.5 pl-5 ${b.ordered ? 'list-decimal' : 'list-disc'}`}>
                {b.items.map((item, j) => (
                  <li key={j}><Inline text={item} /></li>
                ))}
              </Tag>
            );
          }
          case 'table':
            return (
              <div key={i} className="-mx-1 overflow-x-auto rounded-lg border border-sky-400/30">
                <table className="w-full border-collapse text-left text-[13px] leading-snug">
                  <thead>
                    <tr className="bg-sky-500/20">
                      {b.headers.map((h, j) => (
                        <th key={j} className="whitespace-nowrap px-2 py-1.5 font-bold"><Inline text={h} /></th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((row, r) => (
                      <tr key={r} className={r % 2 ? 'bg-sky-500/5' : ''}>
                        {row.map((cell, c) => (
                          <td key={c} className="border-t border-sky-400/20 px-2 py-1.5 align-top"><Inline text={cell} /></td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case 'code':
            return (
              <pre key={i} className="overflow-x-auto whitespace-pre rounded-lg bg-black/25 px-2.5 py-2 font-mono text-[11px] leading-relaxed">
                {b.text}
              </pre>
            );
          default:
            return (
              <p key={i} className="whitespace-pre-line"><Inline text={b.text} /></p>
            );
        }
      })}
    </div>
  );
}
