import type { ReactNode } from "react";

// A small renderer for the diary: headings, paragraphs, lists, tables, code, quotes, rules,
// and inline code, bold, italics and links. It builds React elements, so text is escaped.

const slug = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

export function headingsOf(md: string): { level: number; text: string; id: string }[] {
  const out: { level: number; text: string; id: string }[] = [];
  let fence = false;
  for (const line of md.split("\n")) {
    if (/^\s*```/.test(line)) fence = !fence;
    const m = !fence && /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (m) out.push({ level: m[1]!.length, text: m[2]!.replace(/[`*_]/g, ""), id: slug(m[2]!.replace(/[`*_]/g, "")) });
  }
  return out;
}

const safeHref = (h: string) => /^(https?:\/\/|\/|#|mailto:)/.test(h) || !/^[a-z][a-z0-9+.-]*:/i.test(h);

function inline(text: string, key = ""): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`+)(.+?)\1|\*\*(.+?)\*\*|(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])|(?<![\w_])_(?!\s)(.+?)(?<!\s)_(?![\w_])|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let i = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${key}${i++}`;
    if (m[2] !== undefined) out.push(<code key={k}>{m[2]}</code>);
    else if (m[3] !== undefined) out.push(<strong key={k}>{inline(m[3], k)}</strong>);
    else if (m[4] !== undefined || m[5] !== undefined) out.push(<em key={k}>{inline((m[4] ?? m[5])!, k)}</em>);
    else if (m[6] !== undefined) {
      const href = m[7]!;
      out.push(safeHref(href) ? <a key={k} href={href}>{inline(m[6], k)}</a> : m[6]);
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const splitRow = (line: string) =>
  line.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
const isSep = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line) && line.includes("-");

export function Markdown({ source, afterTitle }: { source: string; afterTitle?: ReactNode }) {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let n = 0;
  const seen = new Map<string, number>();
  while (i < lines.length) {
    const line = lines[i]!;
    const key = `b${n++}`;
    if (!line.trim()) { i++; continue; }

    const fence = /^\s*```(.*)$/.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i]!)) body.push(lines[i++]!);
      i++;
      blocks.push(<pre key={key} tabIndex={0}><code>{body.join("\n")}</code></pre>);
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      const level = Math.min(h[1]!.length + 0, 6);
      const base = slug(h[2]!.replace(/[`*_]/g, ""));
      const c = seen.get(base) ?? 0;
      seen.set(base, c + 1);
      const id = c ? `${base}-${c}` : base;
      const Tag = `h${level}` as "h1";
      blocks.push(<Tag key={key} id={id}>{inline(h[2]!)}</Tag>);
      if (level === 1 && afterTitle && blocks.length === 1) blocks.push(<div key={`${key}-after`}>{afterTitle}</div>);
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { blocks.push(<hr key={key} />); i++; continue; }
    if (line.includes("|") && i + 1 < lines.length && isSep(lines[i + 1]!)) {
      const head = splitRow(line);
      const aligns = splitRow(lines[i + 1]!).map((c) => (/^:-+:$/.test(c) ? "center" : /-:$/.test(c) ? "right" : undefined));
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.trim() && lines[i]!.includes("|")) rows.push(splitRow(lines[i++]!));
      blocks.push(
        <div className="table-wrap" key={key} role="region" aria-label="Table, scrolls sideways on narrow screens" tabIndex={0}>
          <table>
            <thead>
              <tr>{head.map((c, j) => <th scope="col" key={j} style={{ textAlign: aligns[j] }}>{inline(c)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, a) => (
                <tr key={a}>{head.map((_, j) => <td key={j} style={{ textAlign: aligns[j] }}>{inline(r[j] ?? "")}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*>/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]!)) body.push(lines[i++]!.replace(/^\s*>\s?/, ""));
      blocks.push(<blockquote key={key}><p>{inline(body.join(" "))}</p></blockquote>);
      continue;
    }
    const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (li) {
      const ordered = /\d/.test(li[2]!);
      const items: string[] = [];
      while (i < lines.length) {
        const m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]!);
        if (m) { items.push(m[3]!); i++; }
        else if (/^\s{2,}\S/.test(lines[i]!) && items.length) { items[items.length - 1] += ` ${lines[i]!.trim()}`; i++; }
        else break;
      }
      const Tag = ordered ? "ol" : "ul";
      blocks.push(<Tag key={key}>{items.map((t, j) => <li key={j}>{inline(t)}</li>)}</Tag>);
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() &&
      !/^(#{1,6}\s|\s*```|\s*>|\s*([-*+]|\d+[.)])\s)/.test(lines[i]!) &&
      !(lines[i]!.includes("|") && i + 1 < lines.length && isSep(lines[i + 1]!))
    ) para.push(lines[i++]!.trim());
    blocks.push(<p key={key}>{inline(para.join(" "))}</p>);
  }
  return <>{blocks}</>;
}
