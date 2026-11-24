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

function hostEntry(hostId, part, partStart) {
  const entry = { id: hostId, meta: { role: 'host' } }
  if (Number.isInteger(partStart) && partStart > 0) {
    entry.part_start = partStart
    entry.meta.part = partStart
  }
  if (Number.isInteger(part) && part >= 0) {
    entry.part_end = part
    entry.meta.part = part
  }
  return entry
}

function annotationMeta(hostId, part, role) {
  const meta = { role, host_id: hostId }
  if (Number.isInteger(part) && part >= 0) meta.part = part
  return meta
}

function threadEntries(ref, hostId, deps) {
  const entries = [{ id: ref.id, meta: annotationMeta(hostId, ref.part, 'annotation') }]
  const annotation = deps.getMessage(ref.id)
  if (!annotation) return entries
  for (const reply of continuationChain(annotation, deps.getMessage)) {
    if (reply?.id) entries.push({ id: reply.id, meta: annotationMeta(hostId, ref.part, 'annotation_reply') })
  }
  return entries
}

// An open card is drawn under its part, so the host is split around that thread.
// A later part is a new slice starting after the card, not a repeat of the prefix.
function expandHost(message, deps) {
  const openRefs = screenOrder(annotationRefs(message), deps.getMessage)
    .filter((ref) => deps.isOpen(ref.id))
  if (openRefs.length === 0) return [{ id: message.id }]

  const partGroups = []
  const wholeRefs = []
  for (const ref of openRefs) {
    if (!Number.isInteger(ref.part)) {
      wholeRefs.push(ref)
      continue
    }
    const last = partGroups[partGroups.length - 1]
    if (!last || last.part !== ref.part) partGroups.push({ part: ref.part, refs: [ref] })
    else last.refs.push(ref)
  }

  const count = Array.isArray(message.parts) && message.parts.length > 0 ? message.parts.length : null
  const entries = []
  let cursor = 0
  for (const group of partGroups) {
    entries.push(hostEntry(message.id, group.part, cursor))
    for (const ref of group.refs) entries.push(...threadEntries(ref, message.id, deps))
    cursor = group.part + 1
  }

  const moreAfter = count == null ? partGroups.length > 0 : cursor < count
  if (partGroups.length === 0) entries.push(hostEntry(message.id))
  else if (moreAfter && cursor > 0) entries.push(hostEntry(message.id, null, cursor))

  for (const ref of wholeRefs) entries.push(...threadEntries(ref, message.id, deps))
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
    const earlier = (index === -1 ? [] : refs.slice(0, index)).filter((ref) => deps.isOpen(ref.id))
    const entries = [...prefix]
    for (const ref of earlier) {
      entries.push(hostEntry(edge.host.id, ref.part))
      entries.push({ id: ref.id, meta: annotationMeta(edge.host.id, ref.part, 'annotation') })
    }
    entries.push(hostEntry(edge.host.id, edge.part))
    return entries
  }
  const parentId = visibleIncomingId(message)
  if (!parentId || parentId === message.id || seen.has(parentId)) return []
  const parent = deps.getMessage(parentId)
  const parentEntries = parent ? expandHost(parent, deps) : [{ id: parentId }]
  return [...lineBefore(parentId, deps, seen), ...parentEntries]
}

function lineSplits(entries) {
  return entries.some((entry) => entry?.meta?.role === 'annotation' || entry?.meta?.role === 'annotation_reply')
}

// Messages that precede messageId on screen. An annotation target is the host
// cut through its part, with earlier open annotation cards in screen order.
// A later message splits each ancestor around annotation cards that are open,
// and includes the reply thread showing in that card.
// The message itself is split the same way when an annotation on it is open.
// includeMessage also appends it when nothing is open. A ping omits that case,
// because the server delivers the unsliced message beside the line.
export function notificationLine(messageId, {
  getMessage,
  listMessages,
  isOpen,
  includeMessage = false,
} = {}) {
  const deps = {
    getMessage: (id) => (typeof getMessage === 'function' ? getMessage(id) : null),
    listMessages: typeof listMessages === 'function' ? listMessages : () => [],
    isOpen: (id) => (typeof isOpen === 'function' ? !!isOpen(id) : false),
  }
  const line = lineBefore(messageId, deps, new Set())
  const message = messageId ? deps.getMessage(messageId) : null
  if (message?.id) {
    const expanded = expandHost(message, deps)
    if (includeMessage || lineSplits(expanded)) line.push(...expanded)
  }
  return line
}

// True when this message is an annotation, or a reply under one.
// The host must be loaded, because the annotation edge lives on the host.
export function replyOnAnnotation(messageId, { getMessage, listMessages } = {}) {
  const lookup = typeof getMessage === 'function' ? getMessage : () => null
  const hosts = typeof listMessages === 'function' ? listMessages : () => []
  const seen = new Set()
  let currentId = messageId
  while (currentId && !seen.has(currentId)) {
    seen.add(currentId)
    const message = lookup(currentId)
    if (!message?.id) return false
    if (findEdge(message.id, hosts)) return true
    const parentId = visibleIncomingId(message)
    if (!parentId || parentId === message.id) return false
    currentId = parentId
  }
  return false
}
