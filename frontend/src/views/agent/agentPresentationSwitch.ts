/** Native checkboxes toggle their DOM property before change. A rejected revision-checked write must not leave that optimistic DOM state visible. */
export async function reconcileSwitch(event: Event, current: () => boolean, write: (requested: boolean) => Promise<unknown>): Promise<void> {
  const input = (event.currentTarget || event.target) as HTMLInputElement
  const requested = input.checked
  input.checked = current()
  try {
    await write(requested)
  } finally {
    if (input.isConnected) input.checked = current()
  }
}
