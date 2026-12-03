// Serializes draft writes and retains the newest edit while a request is pending.
export function draftQueue<T>(write: (value: T) => Promise<void>) {
  let pending: { value: T } | null = null;
  let running: Promise<void> | null = null;
  async function drain() {
    while (pending) {
      const item = pending;
      pending = null;
      try { await write(item.value); }
      catch (error) { pending ??= item; throw error; }
    }
  }
  return {
    edit(value: T) { pending = { value }; },
    flush() {
      running ??= drain().finally(() => { running = null; });
      return running;
    },
  };
}

let activeDraft: (() => Promise<void>) | undefined;
export function registerDraftFlush(flush: () => Promise<void>) {
  activeDraft = flush;
  return () => { if (activeDraft === flush) activeDraft = undefined; };
}
export async function flushDraftBeforeUpdate() { await activeDraft?.(); }
