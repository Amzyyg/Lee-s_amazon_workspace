// Polite screen-reader announcements rendered by LiveRegion in the shell.
import { readonly, ref } from 'vue'

const message = ref('')
let timer: ReturnType<typeof setTimeout> | null = null

export function announce(text: string): void {
  message.value = ''
  if (timer !== null) clearTimeout(timer)
  // Re-set on the next tick so identical consecutive messages are re-announced.
  timer = setTimeout(() => {
    message.value = text
  }, 30)
}

export function useAnnouncerMessage() {
  return readonly(message)
}
