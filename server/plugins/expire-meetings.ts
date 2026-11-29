import { definePlugin } from 'nitro'
import { deleteExpiredMeetings } from '../../src/db/expiration.server'

export default definePlugin(app => {
  if (import.meta.prerender) return
  let running = false
  async function sweep() {
    if (running) return
    running = true
    try {
      await deleteExpiredMeetings()
    } catch (error) {
      console.error('Could not delete expired meetings', error instanceof Error ? error.message : error)
    } finally {
      running = false
    }
  }
  void sweep()
  const timer = setInterval(sweep, 60_000).unref()
  app.hooks.hook('close', () => clearInterval(timer))
})
