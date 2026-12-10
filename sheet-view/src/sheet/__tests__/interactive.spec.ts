import { describe, it, expect } from 'vitest'
import { escapeHitOnceChords, markChordCells } from '../interactive'

describe('markChordCells', () => {
  // HtmlDivFormatter shape: `.row` of `.column` (chord-over-lyric) units, with
  // a chord-less column rendered as `<div class="chord">` holding only a newline.
  const html =
    '<div class="row">' +
    '<div class="column"><div class="chord">C</div><div class="lyrics">Amazing </div></div>' +
    '<div class="column"><div class="chord">\n</div><div class="lyrics">grace </div></div>' +
    '<div class="column"><div class="chord">G7</div><div class="lyrics">how</div></div>' +
    '</div>'

  it('makes every non-empty chord cell a button', () => {
    const out = markChordCells(html)
    const doc = new DOMParser().parseFromString(out, 'text/html')
    const marked = doc.querySelectorAll('.chord[role="button"]')
    expect([...marked].map((c) => c.textContent)).toEqual(['C', 'G7'])
  })

  it('seeds a roving tab stop: only the first non-empty chord gets tabindex="0" (2.4.3)', () => {
    // The rest get "-1" — still focusable programmatically, but not by Tab —
    // so a long chart is one tab stop, not one per chord. SheetViewer.vue's
    // delegated keydown handler (src/sheet/rovingFocus.ts) moves the "0" with
    // the arrow keys.
    const doc = new DOMParser().parseFromString(markChordCells(html), 'text/html')
    const marked = [...doc.querySelectorAll('.chord[role="button"]')]
    expect(marked.map((c) => c.getAttribute('tabindex'))).toEqual(['0', '-1'])
  })

  it('starts every chord button collapsed (SheetViewer.vue flips this on open/close)', () => {
    const doc = new DOMParser().parseFromString(markChordCells(html), 'text/html')
    const marked = doc.querySelectorAll('.chord[role="button"]')
    expect([...marked].every((c) => c.getAttribute('aria-expanded') === 'false')).toBe(true)
  })

  it('empties the chord-less spacer cell and leaves it inert', () => {
    const doc = new DOMParser().parseFromString(markChordCells(html), 'text/html')
    const empty = [...doc.querySelectorAll('.chord')].find((c) => !c.textContent?.trim())
    expect(empty?.textContent).toBe('')
    expect(empty?.hasAttribute('tabindex')).toBe(false)
  })

  it('does not touch lyric cells', () => {
    const doc = new DOMParser().parseFromString(markChordCells(html), 'text/html')
    expect(doc.querySelector('.lyrics')?.hasAttribute('role')).toBe(false)
  })

  it('strips injected elements the formatter would otherwise pass through raw', () => {
    const dirty =
      '<div class="row"><div class="column"><div class="lyrics">hi ' +
      '<img src=x onerror="alert(1)"> <script>alert(2)</script>there</div></div></div>'
    const out = markChordCells(dirty)
    expect(out).not.toContain('<img')
    expect(out).not.toContain('onerror')
    expect(out).not.toContain('<script')
    // the surrounding lyric text is kept
    expect(out).toContain('hi ')
    expect(out).toContain('there')
  })

  it('strips event-handler and style attributes from allowed elements', () => {
    const out = markChordCells(
      '<div class="chord-sheet" onclick="steal()" style="x"><span onmouseover="x()">a</span></div>',
    )
    expect(out).not.toContain('onclick')
    expect(out).not.toContain('onmouseover')
    expect(out).not.toContain('style')
    expect(out).toContain('class="chord-sheet"')
  })

  it('strips an attacker-supplied role/tabindex/aria-expanded rather than trusting them as "ours"', () => {
    // tabindex/role/aria-expanded are added by this function itself, on the
    // parsed document, *after* sanitizing — they must never be let through
    // from the untrusted input, or a chart could move a chord out of the
    // roving tab order or inject an arbitrary role/aria-expanded elsewhere.
    const out = markChordCells(
      '<div class="chord" role="alert" tabindex="5" aria-expanded="true">C</div>' +
        '<div class="lyrics" role="button" tabindex="0" aria-expanded="true">hi</div>',
    )
    const doc = new DOMParser().parseFromString(out, 'text/html')
    const chord = doc.querySelector('.chord')
    expect(chord?.getAttribute('tabindex')).toBe('0') // ours, not the attacker's "5"
    expect(chord?.getAttribute('role')).toBe('button') // ours, not "alert"
    expect(chord?.getAttribute('aria-expanded')).toBe('false')
    const lyrics = doc.querySelector('.lyrics')
    expect(lyrics?.hasAttribute('role')).toBe(false)
    expect(lyrics?.hasAttribute('tabindex')).toBe(false)
    expect(lyrics?.hasAttribute('aria-expanded')).toBe(false)
  })

  it('drops javascript: hrefs but keeps a safe one', () => {
    const bad = markChordCells('<div><a href="javascript:alert(1)">x</a></div>')
    expect(bad).not.toContain('javascript:')
    const good = markChordCells('<div><a href="https://example.com/song">x</a></div>')
    expect(good).toContain('href="https://example.com/song"')
  })
})

describe('escapeHitOnceChords', () => {
  it('escapes a chord name in single angle brackets', () => {
    expect(escapeHitOnceChords('| <G>')).toBe('| &lt;G&gt;')
    expect(escapeHitOnceChords('<F#m> <Bb7> <Csus4>')).toBe('&lt;F#m&gt; &lt;Bb7&gt; &lt;Csus4&gt;')
  })

  it('leaves real markup alone', () => {
    expect(escapeHitOnceChords('<b>x</b><div class="chord">G</div><Br>')).toBe(
      '<b>x</b><div class="chord">G</div><Br>',
    )
  })

  it('survives markChordCells as visible text instead of being dropped', () => {
    const out = markChordCells('<div class="lyrics">[Dm] / / / | <G></div>')
    const doc = new DOMParser().parseFromString(out, 'text/html')
    expect(doc.body.textContent).toBe('[Dm] / / / | <G>')
  })

  it('keeps the angle brackets around a bracketed hit-once chord as text', () => {
    // HtmlDivFormatter output for `| <[G]>`: the `<` and `>` are lyric text.
    const out = markChordCells(
      '<div class="column"><div class="lyrics">| <</div></div>' +
        '<div class="column"><div class="chord">G</div><div class="lyrics">></div></div>',
    )
    const doc = new DOMParser().parseFromString(out, 'text/html')
    expect(doc.body.textContent).toBe('| <G>')
  })
})
