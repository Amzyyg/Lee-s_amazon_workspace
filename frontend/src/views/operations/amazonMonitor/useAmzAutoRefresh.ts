import { onBeforeUnmount, onMounted } from 'vue'

export const AMZ_REFRESH_INTERVAL = 10 * 60 * 1000

/** One clock for the visible monitor page. Only reads; the caller guards in-flight requests and switch confirmations. */
export function useAmzAutoRefresh(refresh: () => void): void {
  let timer: ReturnType<typeof setInterval> | undefined
  function stop(): void { if (timer !== undefined) clearInterval(timer); timer = undefined }
  function start(): void { timer = setInterval(refresh, AMZ_REFRESH_INTERVAL) }
  function visibilityChanged(): void {
    stop()
    if (document.visibilityState !== 'hidden') { refresh(); start() }
  }
  onMounted(() => {
    if (document.visibilityState !== 'hidden') start()
    document.addEventListener('visibilitychange', visibilityChanged)
  })
  onBeforeUnmount(() => { stop(); document.removeEventListener('visibilitychange', visibilityChanged) })
}
