import { ref, computed, markRaw, watch } from 'vue'
import { defineStore } from 'pinia'
import { ChordProParser, keyHelpers, type Song } from 'chordsheetjs'
import { declaredInstrument, detectInstrument } from '@/chords/detectInstrument'
import { songIdentity, recallKey, rememberKey } from '@/sheet/key'
import { bracketHitOnceChords } from '@/sheet/hitOnce'
import { writerAsMeta } from '@/sheet/credits'
import { readStored, writeStored } from '@/stores/storage'
import {
  isDiagramPosition,
  isInstrument,
  type DiagramPosition,
  type Instrument,
} from '@/chords/types'
import {
  DEFAULT_FONT_SCALE,
  DEFAULT_SHEET_FONT,
  isFontScale,
  isSheetFontId,
  type SheetFontId,
} from '@/sheet/typography'
import { DEFAULT_PAGE_TURNER, isPageTurnerId, type PageTurnerId } from '@/sheet/pageTurner'

type SourceFormat = 'chordpro'
export type ViewFormat = 'chordpro' | 'html' | 'html-inline' | 'pdf'

export function isViewFormat(value: unknown): value is ViewFormat {
  return (
    value === 'chordpro' || value === 'html' || value === 'html-inline' || value === 'pdf'
  )
}

const INSTRUMENT_STORAGE_KEY = 'sheet-view:instrument'
const DIAGRAM_POSITION_STORAGE_KEY = 'sheet-view:diagramPosition'
const PIN_DIAGRAMS_STORAGE_KEY = 'sheet-view:pinDiagrams'
const PERFORMANCE_MODE_STORAGE_KEY = 'sheet-view:performanceMode'
const VIEW_FORMAT_STORAGE_KEY = 'sheet-view:viewFormat'
const FONT_SCALE_STORAGE_KEY = 'sheet-view:fontScale'
const SHEET_FONT_STORAGE_KEY = 'sheet-view:sheetFont'
const PAGE_TURNER_STORAGE_KEY = 'sheet-view:pageTurner'
const DEFAULT_INSTRUMENT: Instrument = 'guitar'
const DEFAULT_DIAGRAM_POSITION: DiagramPosition = 'top'
const DEFAULT_VIEW_FORMAT: ViewFormat = 'html'

const asInstrument = (raw: string): Instrument | null => (isInstrument(raw) ? raw : null)
const asDiagramPosition = (raw: string): DiagramPosition | null =>
  isDiagramPosition(raw) ? raw : null
const asViewFormat = (raw: string): ViewFormat | null => (isViewFormat(raw) ? raw : null)
const asFontScale = (raw: string): number | null => {
  const value = Number(raw)
  return isFontScale(value) ? value : null
}
const asSheetFont = (raw: string): SheetFontId | null => (isSheetFontId(raw) ? raw : null)
const asPageTurner = (raw: string): PageTurnerId | null => (isPageTurnerId(raw) ? raw : null)
const asBoolean = (raw: string): boolean => raw === 'true'

/**
 * Map a human-facing GitHub URL to its CORS-enabled raw equivalent, so a pasted
 * "view this file on GitHub" link fetches the file rather than the HTML page:
 *
 *   github.com/{o}/{r}/blob/{ref}/{path}  → raw.githubusercontent.com/{o}/{r}/{ref}/{path}
 *   github.com/{o}/{r}/raw/{ref}/{path}   → (same)
 *   gist.github.com/{u}/{id}              → gist.githubusercontent.com/{u}/{id}/raw
 *
 * The query and hash are dropped on rewrite (`?plain=1`, `#L4-L9` are page-viewer
 * params). Any other URL — including already-raw links — is returned unchanged.
 */
export function toFetchableUrl(url: URL): URL {
  const host = url.hostname.replace(/^www\./, '')
  const segments = url.pathname.split('/').filter(Boolean)

  if (host === 'github.com' && (segments[2] === 'blob' || segments[2] === 'raw')) {
    const [owner, repo, , ...rest] = segments
    if (owner && repo && rest.length > 0) {
      return new URL(`https://raw.githubusercontent.com/${owner}/${repo}/${rest.join('/')}`)
    }
  }

  if (host === 'gist.github.com') {
    const [user, id] = segments
    if (user && id) {
      return new URL(`https://gist.githubusercontent.com/${user}/${id}/raw`)
    }
  }

  return url
}

export const useSheetStore = defineStore('sheet', () => {
  const rawText = ref<string | null>(null)
  const filename = ref<string | null>(null)
  const song = ref<Song | null>(null)
  const parseError = ref<string | null>(null)
  const sourceFormat = ref<SourceFormat>('chordpro')
  const viewFormat = ref<ViewFormat>(
    readStored(VIEW_FORMAT_STORAGE_KEY, asViewFormat) ?? DEFAULT_VIEW_FORMAT,
  )
  const instrument = ref<Instrument>(
    readStored(INSTRUMENT_STORAGE_KEY, asInstrument) ?? DEFAULT_INSTRUMENT,
  )
  const diagramPosition = ref<DiagramPosition>(
    readStored(DIAGRAM_POSITION_STORAGE_KEY, asDiagramPosition) ?? DEFAULT_DIAGRAM_POSITION,
  )
  // When pinned, the diagram strip stays put (position: sticky) while the chart scrolls.
  const pinDiagrams = ref<boolean>(readStored(PIN_DIAGRAMS_STORAGE_KEY, asBoolean) ?? false)
  // Opt-in tablet layout: controls move to a bottom toolbar with scroll buttons.
  const performanceMode = ref<boolean>(
    readStored(PERFORMANCE_MODE_STORAGE_KEY, asBoolean) ?? false,
  )
  // Whether the "Display" settings panel in the viewer header is expanded.
  // Chart text size multiplier and font — see `src/sheet/typography.ts`.
  const fontScale = ref<number>(
    readStored(FONT_SCALE_STORAGE_KEY, asFontScale) ?? DEFAULT_FONT_SCALE,
  )
  const sheetFont = ref<SheetFontId>(
    readStored(SHEET_FONT_STORAGE_KEY, asSheetFont) ?? DEFAULT_SHEET_FONT,
  )
  // Which key pair a hardware page turner sends — see `src/sheet/pageTurner.ts`.
  const pageTurner = ref<PageTurnerId>(
    readStored(PAGE_TURNER_STORAGE_KEY, asPageTurner) ?? DEFAULT_PAGE_TURNER,
  )
  const showDiagrams = ref(true)
  // `null` means "render in the sheet's own key". Only meaningful when the
  // ChordPro carries a `{key: …}` directive — see `canChangeKey`.
  const targetKey = ref<string | null>(null)
  // A remembered choice is authoritative for the string-count heuristic; a
  // chart's declared instrument (`{meta: instrument …}`) still wins over it.
  // `autoDetecting` marks an assignment that came from a chart/detection rather
  // than the user, so it is neither treated as an explicit choice nor persisted.
  let instrumentPinned = readStored(INSTRUMENT_STORAGE_KEY, asInstrument) !== null
  // The reader's explicit choice, kept so a chart directive that moves the
  // instrument this session can be undone for the next directive-less chart.
  let pinnedInstrument: Instrument = instrument.value
  let autoDetecting = false
  // Marks the `targetKey` assignment in `parse()` that restores a remembered
  // choice, so the persistence watcher does not echo it straight back.
  let restoringKey = false

  /** The key the loaded sheet was written in — `null` without a `{key: …}` line. */
  const originalKey = computed<string | null>(() => (song.value as Song | null)?.key ?? null)
  /** Transpose targets for the current key (minor keys when the song is minor). */
  const availableKeys = computed<string[]>(() => {
    const key = originalKey.value
    if (!key) return []
    try {
      return keyHelpers.getKeys(key)
    } catch {
      // An unparseable `{key: …}` value (`{key: Bogus}`, `{key:}`) makes
      // `getKeys` throw. Degrade to a disabled Key picker rather than letting
      // the exception escape a template read and blank the whole viewer.
      return []
    }
  })
  /** Whether the key can be changed at all — needs a usable original key to move from. */
  const canChangeKey = computed(() => availableKeys.value.length > 0)
  /**
   * The song as it should be rendered: the pristine parse, or a re-keyed copy
   * when a different `targetKey` is chosen. `store.song` always stays original so
   * the transform is idempotent; `changeKey` throws without a `{key}` directive,
   * hence the guard and the belt-and-braces catch.
   */
  const displaySong = computed<Song | null>(() => {
    const s = song.value as Song | null
    if (!s) return null
    const target = targetKey.value
    if (!target || originalKey.value === null || target === originalKey.value) return s
    try {
      return markRaw(s.changeKey(target))
    } catch {
      return s
    }
  })

  watch(
    instrument,
    (value) => {
      if (autoDetecting) return
      instrumentPinned = true
      pinnedInstrument = value
      writeStored(INSTRUMENT_STORAGE_KEY, value)
    },
    { flush: 'sync' },
  )

  // Nothing auto-detects a diagram position, so no pinned/auto bookkeeping —
  // every assignment is an explicit user choice worth persisting.
  watch(diagramPosition, (value) => writeStored(DIAGRAM_POSITION_STORAGE_KEY, value), {
    flush: 'sync',
  })
  watch(pinDiagrams, (value) => writeStored(PIN_DIAGRAMS_STORAGE_KEY, String(value)), {
    flush: 'sync',
  })
  watch(performanceMode, (value) => writeStored(PERFORMANCE_MODE_STORAGE_KEY, String(value)), {
    flush: 'sync',
  })
  watch(fontScale, (value) => writeStored(FONT_SCALE_STORAGE_KEY, String(value)), {
    flush: 'sync',
  })
  watch(sheetFont, (value) => writeStored(SHEET_FONT_STORAGE_KEY, value), { flush: 'sync' })
  watch(pageTurner, (value) => writeStored(PAGE_TURNER_STORAGE_KEY, value), { flush: 'sync' })
  watch(viewFormat, (value) => writeStored(VIEW_FORMAT_STORAGE_KEY, value), { flush: 'sync' })
  // Not a global preference — remembered per song so reopening a chart brings
  // back the key it was last read in (see `src/sheet/key.ts`).
  watch(
    targetKey,
    (value) => {
      if (restoringKey) return
      rememberKey(songIdentity(song.value as Song | null, filename.value), value)
    },
    { flush: 'sync' },
  )

  function parse() {
    const text = rawText.value
    if (!text) {
      song.value = null
      parseError.value = null
      return
    }
    if (!text.trim()) {
      song.value = null
      parseError.value = 'That file is empty.'
      return
    }
    try {
      switch (sourceFormat.value) {
        case 'chordpro':
          song.value = markRaw(new ChordProParser().parse(bracketHitOnceChords(writerAsMeta(text))))
          break
      }
      parseError.value = null
    } catch (err) {
      song.value = null
      parseError.value = err instanceof Error ? err.message : String(err)
      return
    }
    // Post-parse bookkeeping. A failure here (instrument guess, key recall) must
    // never discard a song that parsed cleanly, so it sits outside the catch.
    //
    // Instrument selection, in priority order:
    //   1. the chart's declared instrument (`{meta: instrument …}`) — always
    //      wins, not persisted;
    //   2. the reader's stored preference, if they have ever set one — restored
    //      here so a previous chart's directive does not linger;
    //   3. otherwise the string-count heuristic.
    if (song.value) {
      const declared = declaredInstrument(song.value as Song)
      autoDetecting = true
      if (declared) {
        instrument.value = declared
      } else if (instrumentPinned) {
        instrument.value = pinnedInstrument
      } else {
        instrument.value = detectInstrument(song.value as Song)
      }
      autoDetecting = false
    }
    // Reopen the sheet in the key it was last read in, if that key is still a
    // valid target for its (possibly edited) original key.
    restoringKey = true
    const remembered = recallKey(songIdentity(song.value as Song | null, filename.value))
    targetKey.value = remembered && availableKeys.value.includes(remembered) ? remembered : null
    restoringKey = false
  }

  async function loadFile(file: File) {
    // Read first, mutate after — a rejected read (file moved, permission
    // revoked) then leaves the store untouched instead of stranding the new
    // filename on top of the old chart. The caller surfaces the rejection.
    const text = await file.text()
    filename.value = file.name
    rawText.value = text
    parse()
  }

  /** Last path segment of a URL, decoded — or the hostname when there is none. */
  function filenameFromUrl(url: URL): string {
    const last = url.pathname.split('/').filter(Boolean).pop()
    try {
      return last ? decodeURIComponent(last) : url.hostname
    } catch {
      return last ?? url.hostname
    }
  }

  /**
   * Fetch a chart from `rawUrl` and load it as if it had been dropped in.
   * Throws on a bad URL or a failed fetch so the caller can surface the message;
   * a fetched-but-unparseable body lands in `parseError` like any other sheet.
   */
  async function loadFromUrl(rawUrl: string) {
    let url: URL
    try {
      url = new URL(rawUrl)
    } catch {
      throw new Error('That does not look like a valid URL.')
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error('The URL must start with http:// or https://.')
    }
    let res: Response
    try {
      res = await fetch(toFetchableUrl(url).href)
    } catch {
      throw new Error(
        'Could not load that URL. The site may block cross-origin requests (CORS) or ' +
          'require a browser. Try downloading the file and dropping it in instead.',
      )
    }
    if (!res.ok) {
      throw new Error(`Could not fetch the chart — the server returned ${res.status}.`)
    }
    const text = await res.text()
    if (/^\s*<(?:!doctype html|html[\s>])/i.test(text)) {
      throw new Error(
        'That URL returned a web page, not a chart file. Link directly to the .cho or .txt file.',
      )
    }
    // A rewritten GitHub URL points at the raw host; the original URL still
    // carries the real filename (and avoids naming a gist chart "raw").
    filename.value = filenameFromUrl(url)
    rawText.value = text
    parse()
  }

  function reset() {
    rawText.value = null
    filename.value = null
    song.value = null
    parseError.value = null
    sourceFormat.value = 'chordpro'
    showDiagrams.value = true
    targetKey.value = null
    // keep `instrument`, `diagramPosition`, `pinDiagrams`, `performanceMode`, `viewFormat`,
    // `fontScale`, `sheetFont` and `pageTurner` — they are user preferences
    // that outlive a single sheet.
    // `targetKey` is song-scoped (like `showDiagrams`) so it is cleared here, but
    // the per-song choice stays in localStorage and is restored on reload.
  }

  return {
    rawText,
    filename,
    song,
    parseError,
    sourceFormat,
    viewFormat,
    instrument,
    diagramPosition,
    pinDiagrams,
    performanceMode,
    fontScale,
    sheetFont,
    pageTurner,
    showDiagrams,
    targetKey,
    originalKey,
    availableKeys,
    canChangeKey,
    displaySong,
    loadFile,
    loadFromUrl,
    reset,
  }
})
