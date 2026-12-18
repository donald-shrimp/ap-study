// Serialize edits, not just writes. Each edit must see the preceding edit's
// payload and the revision that the store actually committed.
export function createSessionEdits({read, validate, persist, same, flushWrites}) {
  const drafts = new Map();
  let tail = Promise.resolve();
  let queued = 0;

  function edit(id, change) {
    queued++;
    const operation = tail.then(async () => {
      const row = read(id);
      if (!row) throw Error('学習記録が見つかりません。');
      const draft = drafts.get(id);
      const next = structuredClone(draft?.payload ?? row.payload);
      change(next);
      validate(next);
      if (!draft && same(next, row.payload)) return false;

      // Retrying a failed edit must use the original revision. Refreshing the
      // list in the meantime must not silently overwrite another device's work.
      const revision = draft?.revision ?? row.localRevision;
      const pending = {payload:next, revision};
      drafts.set(id,pending);
      try {
        await persist(next,revision);
      } catch (error) {
        pending.error = error;
        throw error;
      }
      drafts.delete(id);
      return true;
    }).finally(() => { queued--; });
    // Invalid actions fail their caller, but do not leave an unsaved draft
    // that would block every future navigation. Write failures live on drafts.
    tail = operation.catch(() => {});
    return operation;
  }

  async function flush({allowUncommitted=false}={}) {
    // A keystroke can arrive while awaiting either the edit or the store.
    while (true) {
      const snapshot = tail;
      let failure;
      await snapshot;
      try { await flushWrites(); } catch (error) { failure = error; }
      if (snapshot !== tail) continue;
      if (allowUncommitted) return;
      if (failure) throw failure;
      if (drafts.size) throw drafts.values().next().value.error ?? Error('入力内容がまだ保存できていません。');
      return;
    }
  }

  function discard(id) {
    if (queued) throw Error('保存中の回答があります。');
    drafts.delete(id);
  }

  return {
    edit, flush,
    draft:id=>drafts.get(id)?.payload,
    hasUnsaved:()=>queued>0 || drafts.size>0,
    // Only after the caller has explicitly resolved a store conflict.
    discard
  };
}
