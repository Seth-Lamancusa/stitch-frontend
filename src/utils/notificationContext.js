import {
  annotationRefs,
  continuationChain,
  orderAnnotationRefs,
} from './annotations.js'
import { visibleIncomingId } from '../store/branchContext.js'

function screenOrder(refs, getMessage) {
  const byPart = new Map()
  const wholes = []
  for (const ref of refs) {
    if (Number.isInteger(ref.part)) {
      if (!byPart.has(ref.part)) byPart.set(ref.part, [])
      byPart.get(ref.part).push(ref)
    } else {
      wholes.push(ref)
    }
  }
  const ordered = []
  const timeOf = (ref) => getMessage(ref.id)?.timestamp
  for (const part of [...byPart.keys()].sort((a, b) => a - b)) {
    ordered.push(...orderAnnotationRefs(byPart.get(part), timeOf))
  }
  ordered.push(...orderAnnotationRefs(wholes, timeOf))
  return ordered
}

function findEdge(annotationId, listMessages) {
  if (!annotationId) return null
  for (const host of listMessages()) {
    if (!host?.id || host.id === annotationId) continue
    for (const ref of annotationRefs(host)) {
      if (ref.id === annotationId) return { host, part: ref.part }
    }
  }
  return null
}

// A closed annotation contributes only its root message (first layer).
// An open annotation contributes its root (recursively expanded) plus its
// visible reply chain (each reply also recursively expanded).
function threadEntries(ref, deps, seen) {
  if (!ref?.id || seen.has(ref.id)) return []
  if (!deps.isOpen(ref.id)) return [{ id: ref.id }]
  const annotation = deps.getMessage(ref.id)
  if (!annotation?.id) return [{ id: ref.id }]
  const nextSeen = new Set(seen)
  nextSeen.add(ref.id)
  const entries = [...expandHost(annotation, deps, nextSeen)]
  for (const reply of continuationChain(annotation, deps.getMessage)) {
    if (!reply?.id || nextSeen.has(reply.id)) continue
    nextSeen.add(reply.id)
    entries.push(...expandHost(reply, deps, nextSeen))
  }
  return entries
}

function lastPartIndex(host, groups) {
  if (Array.isArray(host?.parts) && host.parts.length > 0) return host.parts.length - 1
  if (Array.isArray(host?.part_ids) && host.part_ids.length > 0) return host.part_ids.length - 1
  return groups.length > 0 ? groups[groups.length - 1].part : 0
}

// Part ids through `throughPart`, with annotations inserted after their part.
// A missing id means parts have not been minted through `throughPart` yet, so
// the host stays one id and trailing parts are never silently dropped.
function partSpan(host, groups, throughPart, deps, seen) {
  const ids = host?.part_ids
  const complete = Array.isArray(ids) && Number.isInteger(throughPart) && throughPart >= 0
    && [...Array(throughPart + 1).keys()].every((index) => typeof ids[index] === 'string' && ids[index])
  if (!complete) {
    const entries = [{ id: host.id }]
    for (const group of groups) {
      if (group.part > throughPart) continue
      for (const ref of group.refs) entries.push(...threadEntries(ref, deps, seen))
    }
    return entries
  }
  const entries = []
  let cursor = 0
  for (const group of groups) {
    if (group.part > throughPart) break
    for (let index = cursor; index <= group.part; index += 1) {
      entries.push({ id: ids[index] })
    }
    for (const ref of group.refs) entries.push(...threadEntries(ref, deps, seen))
    cursor = group.part + 1
  }
  for (let index = cursor; index <= throughPart; index += 1) {
    entries.push({ id: ids[index] })
  }
  return entries
}

function groupParts(refs) {
  const groups = []
  for (const ref of refs) {
    if (!Number.isInteger(ref.part)) continue
    const last = groups[groups.length - 1]
    if (!last || last.part !== ref.part) groups.push({ part: ref.part, refs: [ref] })
    else last.refs.push(ref)
  }
  return groups
}

// Expand a host message through its last part, interleaving every annotation
// under its part (closed = root only, open = root + visible reply chain),
// followed by whole-message annotations. A host with no part annotations stays
// one id.
function expandHost(message, deps, seen = new Set()) {
  const refs = screenOrder(annotationRefs(message), deps.getMessage)
  if (refs.length === 0) return [{ id: message.id }]

  const partRefs = refs.filter((ref) => Number.isInteger(ref.part))
  const wholeRefs = refs.filter((ref) => !Number.isInteger(ref.part))
  const entries = []
  if (partRefs.length === 0) {
    entries.push({ id: message.id })
  } else {
    const groups = groupParts(partRefs)
    const through = lastPartIndex(message, groups)
    entries.push(...partSpan(message, groups, through, deps, seen))
  }
  for (const ref of wholeRefs) entries.push(...threadEntries(ref, deps, seen))
  return entries
}

function lineBefore(messageId, deps, seen) {
  if (!messageId || seen.has(messageId)) return []
  const message = deps.getMessage(messageId)
  if (!message?.id) return []
  seen.add(message.id)
  const edge = findEdge(message.id, deps.listMessages)
  if (edge?.host?.id) {
    const prefix = lineBefore(edge.host.id, deps, seen)
    const refs = screenOrder(annotationRefs(edge.host), deps.getMessage)
    const index = refs.findIndex((ref) => ref.id === message.id)
    const earlier = index === -1 ? [] : refs.slice(0, index)
    const earlierParts = earlier.filter((ref) => Number.isInteger(ref.part))
    const earlierWholes = earlier.filter((ref) => !Number.isInteger(ref.part))
    if (!Number.isInteger(edge.part)) {
      const hostEntries = earlierParts.length === 0
        ? [{ id: edge.host.id }]
        : partSpan(edge.host, groupParts(earlierParts), lastPartIndex(edge.host, groupParts(earlierParts)), deps, seen)
      const wholeEntries = []
      for (const ref of earlierWholes) wholeEntries.push(...threadEntries(ref, deps, seen))
      return [...prefix, ...hostEntries, ...wholeEntries]
    }
    const groups = groupParts(earlierParts)
    return [...prefix, ...partSpan(edge.host, groups, edge.part, deps, seen)]
  }
  const parentId = visibleIncomingId(message)
  if (!parentId || parentId === message.id || seen.has(parentId)) return []
  const parent = deps.getMessage(parentId)
  const parentEntries = parent ? expandHost(parent, deps, new Set(seen)) : [{ id: parentId }]
  return [...lineBefore(parentId, deps, seen), ...parentEntries]
}

function lineSplits(message, entries) {
  return entries.length > 1 || entries.some((entry) => entry?.id && entry.id !== message?.id)
}

function lineDeps({ getMessage, listMessages, isOpen } = {}) {
  return {
    getMessage: (id) => (typeof getMessage === 'function' ? getMessage(id) : null),
    listMessages: typeof listMessages === 'function' ? listMessages : () => [],
    isOpen: (id) => (typeof isOpen === 'function' ? !!isOpen(id) : false),
  }
}

// Context stored on a new annotation: the visible branch through the host,
// with annotations expanded (closed = root only, open = visible reply chain).
// A part annotation continues the host through that part. Parts that are not
// minted yet stay as the host id.
export function annotationContextLine(hostId, part, options = {}) {
  const deps = lineDeps(options)
  const prefix = lineBefore(hostId, deps, new Set())
  const host = hostId ? deps.getMessage(hostId) : null
  if (!host?.id) return prefix
  if (!Number.isInteger(part)) return [...prefix, ...expandHost(host, deps, new Set())]
  const refs = screenOrder(annotationRefs(host), deps.getMessage)
    .filter((ref) => Number.isInteger(ref.part) && ref.part <= part)
  return [...prefix, ...partSpan(host, groupParts(refs), part, deps, new Set())]
}

// The structural line, with the on-screen rows before the host in front.
// A context walk can show messages that are not the host's reply parents.
// Rows after the host stay out. The host's own expansion is kept.
export function annotationContextFromScreen(hostId, part, screenIds, options = {}) {
  const structural = annotationContextLine(hostId, part, options)
  const screen = Array.isArray(screenIds) ? screenIds.filter((id) => id != null && id !== '') : []
  let at = -1
  for (let index = 0; index < screen.length; index += 1) {
    if (String(screen[index]) === String(hostId)) at = index
  }
  if (at < 0) return structural
  const before = screen.slice(0, at).map((id) => String(id))
  const beforeSet = new Set(before)
  const tail = []
  let inTail = false
  for (const entry of structural) {
    if (!inTail && entry?.id != null && beforeSet.has(String(entry.id))) continue
    inTail = true
    tail.push(entry)
  }
  if (!tail.length) tail.push({ id: hostId })
  const tailIds = new Set(tail.map((entry) => (entry?.id == null ? '' : String(entry.id))))
  const prefix = before.filter((id) => !tailIds.has(id)).map((id) => ({ id }))
  return [...prefix, ...tail]
}

// Messages that precede messageId on screen. Closed annotations contribute
// their root message only; open annotations include their visible reply chain.
// Replies to a part annotation stop at that part; replies to or pings of a
// host include all parts through the last part. includeMessage appends the
// message. A ping omits an unsplit message because the server delivers it
// beside the line.
export function notificationLine(messageId, {
  getMessage,
  listMessages,
  isOpen,
  includeMessage = false,
} = {}) {
  const deps = lineDeps({ getMessage, listMessages, isOpen })
  const line = lineBefore(messageId, deps, new Set())
  const message = messageId ? deps.getMessage(messageId) : null
  if (message?.id) {
    const expanded = expandHost(message, deps, new Set())
    if (includeMessage || lineSplits(message, expanded)) line.push(...expanded)
  }
  return line
}

// The strung-out annotation: the same line a reply would send, then the replies
// under that annotation. The clicked message stays in the list.
export function annotationThreadIds(messageId, deps) {
  const lookup = deps?.getMessage
  const message = typeof lookup === 'function' ? lookup(messageId) : null
  const rootId = message?.annotation_id || messageId
  const ids = []
  const seen = new Set()
  const push = (id) => {
    if (!id || seen.has(id)) return
    seen.add(id)
    ids.push(id)
  }
  for (const entry of notificationLine(rootId, { ...deps, includeMessage: true })) push(entry?.id)
  const root = typeof lookup === 'function' ? lookup(rootId) : null
  for (const reply of continuationChain(root, lookup)) push(reply?.id)
  push(messageId)
  return ids
}
