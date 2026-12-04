import { Marked } from 'marked'
import DOMPurify from 'dompurify'

/** Markdown for notes: GitHub-style (tables, task lists, strikethrough), line breaks kept, output sanitised. */
let n = 0
const md = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    // Interactive checkboxes. The index says which "[ ]" in the source to flip.
    checkbox({ checked }) {
      return `<input type="checkbox" data-check="${n++}" ${checked ? 'checked' : ''}> `
    },
  },
})

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer')
  }
  if (node.tagName === 'IMG') node.setAttribute('loading', 'lazy')
})

export function renderMd(src: string): string {
  n = 0
  const html = md.parse(src || '', { async: false }) as string
  return DOMPurify.sanitize(html, { ADD_ATTR: ['data-check', 'target'], FORBID_TAGS: ['style', 'form'] })
}

const TASK = /^(\s*(?:[-*+]|\d+[.)])\s+)\[( |x|X)\]/gm

/** Flip the nth task-list checkbox in the markdown source. */
export function toggleCheck(src: string, index: number): string {
  let i = -1
  return src.replace(TASK, (all, pre: string, mark: string) => {
    i++
    return i === index ? `${pre}[${mark === ' ' ? 'x' : ' '}]` : all
  })
}

/** Open and done checkbox counts, for the card footer. */
export function checkCounts(src: string) {
  let open = 0
  let done = 0
  for (const m of (src || '').matchAll(TASK)) m[2] === ' ' ? open++ : done++
  return { open, done, total: open + done }
}

/** Plain text, one line: for a task title or a card with no title. */
export function plainLine(src: string, max = 140): string {
  const line =
    (src || '')
      .split('\n')
      .map((l) => l.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/^\s*(#{1,6}|>|[-*+]|\d+[.)]|- \[[ xX]\])\s+/, '').replace(/[*_`~]/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim())
      .find(Boolean) ?? ''
  return line.slice(0, max)
}
