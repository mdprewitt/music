/**
 * Credit lines shown under the title: `{artist}`, `{writer}` and `{lyricist}`.
 *
 * chordsheetjs keeps `{artist}` and `{lyricist}` as metadata but silently
 * drops `{writer}` (it is not a standard ChordPro directive), so before
 * parsing {@link writerAsMeta} rewrites it as `{meta: writer …}`, which the
 * parser does keep.
 */
import type { Song } from 'chordsheetjs'

export type CreditKind = 'artist' | 'writer' | 'lyricist'

export interface Credit {
  kind: CreditKind
  text: string
}

const WRITER_DIRECTIVE = /^(\s*)\{\s*writer\s*:\s*(.*?)\s*\}\s*$/i

export function writerAsMeta(text: string): string {
  return text
    .split('\n')
    .map((line) =>
      line.replace(WRITER_DIRECTIVE, (_m, indent: string, value: string) =>
        value ? `${indent}{meta: writer ${value}}` : line,
      ),
    )
    .join('\n')
}

function metaList(song: Song, key: string): string[] {
  let raw: unknown
  try {
    raw = song.metadata.get(key)
  } catch {
    return []
  }
  const values = Array.isArray(raw) ? raw : [raw]
  return values
    .filter((v): v is string => typeof v === 'string')
    .map((v) => v.trim())
    .filter(Boolean)
}

const PREFIX: Record<CreditKind, string> = {
  artist: '',
  writer: 'Written by ',
  lyricist: 'Lyrics by ',
}

/** The song's credits, in display order, one entry per directive kind present. */
export function songCredits(song: Song): Credit[] {
  const credits: Credit[] = []
  for (const kind of ['artist', 'writer', 'lyricist'] as const) {
    const names = metaList(song, kind)
    if (names.length) credits.push({ kind, text: PREFIX[kind] + names.join(', ') })
  }
  return credits
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Insert the credits into `HtmlDivFormatter` output, right after its
 * title/subtitle headings (i.e. before the `.chord-sheet` body).
 */
export function insertCreditsHtml(html: string, credits: Credit[]): string {
  if (!credits.length) return html
  const block =
    '<div class="credits">' +
    credits.map((c) => `<p class="credit ${c.kind}">${escapeHtml(c.text)}</p>`).join('') +
    '</div>'
  const at = html.indexOf('<div class="chord-sheet"')
  return at < 0 ? block + html : html.slice(0, at) + block + html.slice(at)
}

/** Minimal shape of chordsheetjs' PDF `layout.header` config that we touch. */
export interface PdfHeader {
  height: number
  content: Array<Record<string, unknown>>
}

/**
 * The PDF formatter's default header already prints `By %{artist} %{subtitle}`
 * under the title, so only the writer and lyricist need adding: one extra
 * line, styled like the artist line, just below it. (`layout.header.content`
 * is an array, which chordsheetjs replaces rather than merges, so the whole
 * default header is passed back with the line appended.)
 */
export function pdfHeaderWithCredits(header: PdfHeader, credits: Credit[]): PdfHeader {
  const text = credits
    .filter((c) => c.kind !== 'artist')
    .map((c) => c.text)
    .join(' · ')
  if (!text) return header
  const byLine = header.content.find(
    (item) => typeof item.template === 'string' && item.template.includes('%{artist}'),
  )
  const y = ((byLine?.position as { y?: number } | undefined)?.y ?? 38) + 10
  return {
    ...header,
    height: Math.max(header.height, y + 12),
    content: [
      ...header.content,
      {
        type: 'text',
        value: text,
        style: byLine?.style ?? { name: 'NimbusSansL-Reg', style: 'normal', size: 10, color: 100 },
        position: { x: 'left', y },
      },
    ],
  }
}
