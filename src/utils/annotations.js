import { contentText } from './messageCompat.js'

const TEXT_TYPES = new Set(['message', 'note', 'document', 'annotation'])
const FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/

export function splitParagraphs(content) {
  if (typeof content !== 'string' || content.trim() === '') return []
  const parts = []
  const buf = []
  let fence = null
  let math = null

  function flush() {
    const text = buf.join('').replace(/^[\r\n]+|[\r\n]+$/g, '')
    buf.length = 0
    if (text.trim() === '') return
    parts.push({ representations: [{ type: 'text', content: text }] })
  }

  for (const line of content.split(/(?<=\n)/)) {
    const body = line.replace(/[\r\n]+$/, '')
    if (fence) {
      buf.push(line)
      if (isClosingFence(body, fence)) fence = null
      continue
    }
    if (math) {
      buf.push(line)
      math = advanceMath(body, math)
      continue
    }
    const opener = openingFence(body)
    if (opener) {
      buf.push(line)
      fence = opener
      continue
    }
    if (body.trim() === '') {
      if (buf.length) flush()
      continue
    }
    buf.push(line)
    math = advanceMath(body, null)
  }

  if (buf.length) flush()
  return parts
}

function fenceMatch(body) {
  const matched = FENCE.exec(body)
  if (!matched) return null
  return { char: matched[2][0], length: matched[2].length, info: matched[3] }
}

function openingFence(body) {
  const matched = fenceMatch(body)
  if (!matched) return null
  return { char: matched.char, length: matched.length }
}

function isClosingFence(body, open) {
  const matched = fenceMatch(body)
  if (!matched) return false
  return matched.char === open.char && matched.length >= open.length && matched.info.trim() === ''
}

function escaped(text, index) {
  let slashes = 0
  for (let cursor = index - 1; cursor >= 0 && text[cursor] === '\\'; cursor -= 1) slashes += 1
  return slashes % 2 === 1
}

function advanceMath(text, state) {
  let index = 0
  while (index < text.length) {
    if (!state) {
      if (text.startsWith('$$', index) && !escaped(text, index)) {
        state = '$$'
        index += 2
        continue
      }
      if (text.startsWith('\\[', index)) {
        state = 'bracket'
        index += 2
        continue
      }
      index += 1
      continue
    }
    if (state === '$$') {
      if (text.startsWith('$$', index) && !escaped(text, index)) {
        state = null
        index += 2
        continue
      }
      index += 1
      continue
    }
    if (text.startsWith('\\]', index)) {
      state = null
      index += 2
      continue
    }
    index += 1
  }
  return state
}

export function displayParts(message) {
  if (!message) return null
  const type = message.type || 'message'
  if (!TEXT_TYPES.has(type)) return null
  if (!Array.isArray(message.parts) || message.parts.length === 0) return null
  return message.parts
}

// A part that is only a function call or result. Text on the same part wins,
// so a sentence that mentions a call stays a sentence.
export function functionPartMessage(part) {
  const representations = Array.isArray(part?.representations) ? part.representations : []
  const hasText = representations.some((item) => (
    item && item.type === 'text' && typeof item.content === 'string' && item.content.trim() !== ''
  ))
  if (hasText) return null
  const call = representations.find((item) => item?.type === 'function_invocation')
  if (call) return { type: 'function_invocation', content: call.content || {} }
  const response = representations.find((item) => item?.type === 'function_response')
  if (response) return { type: 'function_response', content: response.content || {} }
  return null
}

export function partText(part) {
  const representations = Array.isArray(part?.representations) ? part.representations : []
  const texts = representations
    .filter((item) => item && item.type === 'text' && typeof item.content === 'string')
    .map((item) => item.content)
  if (texts.length) return texts.join('\n\n')

  const file = representations.find((item) => item?.type === 'file')
  if (file) {
    const name = file.content?.filename
    return typeof name === 'string' && name ? name : 'File'
  }
  const call = representations.find((item) => item?.type === 'function_invocation')
  if (call) {
    const name = call.content?.name
    return typeof name === 'string' && name ? name : 'Function call'
  }
  if (representations.some((item) => item?.type === 'function_response')) return 'Function response'
  return ''
}

export function annotationRefs(message) {
  const raw = message?.annotations
  if (!Array.isArray(raw)) return []
  const refs = []
  for (const item of raw) {
    if (!item || typeof item.id !== 'string' || !item.id) continue
    const ref = { id: item.id }
    if (Number.isInteger(item.part) && item.part >= 0) ref.part = item.part
    refs.push(ref)
  }
  return refs
}

export function refsForPart(refs, index) {
  return (refs || []).filter((ref) => ref.part === index)
}

function createdTime(value) {
  if (value == null || value === '') return null
  const time = new Date(value).getTime()
  return Number.isFinite(time) ? time : null
}

// Earlier annotations first. Refs without a created time keep their current order
// until that time is known, then they slot in.
export function orderAnnotationRefs(refs, createdAt) {
  const list = refs || []
  const lookup = typeof createdAt === 'function' ? createdAt : () => null
  return list
    .map((ref, index) => ({ ref, index, time: createdTime(lookup(ref)) }))
    .sort((a, b) => {
      if (a.time != null && b.time != null && a.time !== b.time) return a.time - b.time
      return a.index - b.index
    })
    .map((item) => item.ref)
}

export function wholeMessageRefs(refs) {
  return (refs || []).filter((ref) => ref.part == null)
}

export function withoutAnnotation(annotations, annotationId) {
  if (!Array.isArray(annotations)) return annotations
  return annotations.filter((item) => item && item.id !== annotationId)
}

// When `nextMessage` is an annotation root directly attached to `message`,
// return { annotationId, maxPartIndex } so the host renders only up through
// the annotated part and suppresses the duplicate inline card for `nextMessage`.
export function hostAnnotationContinuation(message, nextMessage) {
  if (!message?.id || !nextMessage?.id) return null
  if (String(nextMessage.annotation_id || '') !== String(nextMessage.id)) return null
  if (String(nextMessage.host_id || '') !== String(message.id)) return null
  const match = annotationRefs(message).find((ref) => String(ref.id) === String(nextMessage.id))
  const maxPartIndex = match && Number.isInteger(match.part) ? match.part : null
  return {
    annotationId: String(nextMessage.id),
    maxPartIndex,
  }
}

export function previewLine(content, limit = 96) {
  const flat = contentText(content).replace(/\s+/g, ' ').trim()
  if (flat.length <= limit) return flat
  return `${flat.slice(0, limit - 1).trimEnd()}…`
}

function idList(value) {
  if (!Array.isArray(value)) return []
  return value.filter((id) => id != null && id !== '')
}

// The one outgoing message to keep walking. default_outgoing wins whether the
// edge is a reply or a stitch. Otherwise the last reply, using reply_order the
// same way the thread does, then the latest reply. child_ids arrive oldest first.
// Stitches that are not default_outgoing are not followed inside annotation boxes.
export function continuationId(message) {
  if (!message) return null
  const childIds = idList(message.child_ids)
  const stitchIds = idList(message.stitch_child_ids)
  const pool = new Map()
  for (const id of [...childIds, ...stitchIds]) pool.set(String(id), id)
  if (pool.size === 0) return null

  const explicit = message.default_outgoing
  if (explicit != null && explicit !== '' && pool.has(String(explicit))) {
    return pool.get(String(explicit))
  }

  const order = idList(message.reply_order)
  if (order.length > 0 && childIds.length > 0) {
    const orderIndex = new Map(order.map((id, index) => [String(id), index]))
    const replies = [...childIds].sort((a, b) => {
      const ai = orderIndex.has(String(a)) ? orderIndex.get(String(a)) : null
      const bi = orderIndex.has(String(b)) ? orderIndex.get(String(b)) : null
      if (ai == null && bi == null) return 0
      if (ai == null) return -1
      if (bi == null) return 1
      return ai - bi
    })
    return replies[replies.length - 1]
  }

  return childIds.length > 0 ? childIds[childIds.length - 1] : null
}

// Messages along the default path, not including the start. Stops at a cycle,
// a missing body, or the limit. The caller renders this list flat.
export function continuationChain(message, lookup, limit = 100) {
  const chain = []
  const seen = new Set()
  if (message?.id != null) seen.add(String(message.id))
  let current = message
  while (current && chain.length < limit) {
    const next = continuationId(current)
    if (next == null || seen.has(String(next))) break
    seen.add(String(next))
    const loaded = typeof lookup === 'function' ? lookup(next) : null
    if (!loaded) break
    chain.push(loaded)
    current = loaded
  }
  return chain
}

// All messages currently visible on screen for a thread: the visible branch
// (spine) plus any open annotations attached to visible messages and their
// rendered continuation chains (recursively for nested annotations).
export function visibleOnScreenMessages(branchMessages, { getMessage, isOpen, limit = 100 } = {}) {
  const result = []
  const seen = new Set()
  const lookup = typeof getMessage === 'function' ? getMessage : () => null
  const openCheck = typeof isOpen === 'function' ? isOpen : () => false

  const visit = (message) => {
    if (!message || message.id == null) return
    const key = String(message.id)
    if (seen.has(key)) return
    seen.add(key)
    result.push(message)

    for (const ref of annotationRefs(message)) {
      if (!openCheck(ref.id)) continue
      const annotation = lookup(ref.id)
      if (!annotation) continue
      visit(annotation)
      for (const reply of continuationChain(annotation, lookup, limit)) {
        visit(reply)
      }
    }
  }

  for (const message of branchMessages || []) {
    visit(message)
  }
  return result
}
