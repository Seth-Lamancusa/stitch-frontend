import { onMounted, onBeforeUnmount } from 'vue'
import { useStore } from 'vuex'

const KONAMI = [
  'ArrowUp',
  'ArrowUp',
  'ArrowDown',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowLeft',
  'ArrowRight',
  'b',
  'a',
]

function isTypingTarget(el) {
  if (!el || el === document.body) return false
  const tag = el.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return Boolean(el.isContentEditable)
}

/**
 * Hidden Konami sequence. Shows a toast and a short-lived console banner.
 * Ignores keystrokes while the user is typing in a field.
 */
export function useKonamiEgg() {
  const store = useStore()
  let index = 0

  const onKeydown = (event) => {
    if (isTypingTarget(event.target)) {
      index = 0
      return
    }
    const expected = KONAMI[index]
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
    if (key === expected) {
      index += 1
      if (index === KONAMI.length) {
        index = 0
        store.dispatch('ui/showToast', {
          message: 'A stitch in time. — stitch-devbot',
          type: 'info',
          duration: 5000,
        })
        // eslint-disable-next-line no-console
        console.log('%c stitch-devbot %c pulled the thread ',
          'background:#598958;color:#fffcef;padding:2px 6px;border-radius:3px 0 0 3px;',
          'background:#1f2428;color:#fffcef;padding:2px 6px;border-radius:0 3px 3px 0;')
      }
      return
    }
    index = key === KONAMI[0] ? 1 : 0
  }

  onMounted(() => {
    window.addEventListener('keydown', onKeydown)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeydown)
  })
}
