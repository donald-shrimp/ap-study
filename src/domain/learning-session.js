// Only facts about progress enter this module. No answer keys, DOM or record format.
export function reviewOpen({timing, allSubmitted=false, finished=false}) {
  switch (timing) {
    case 'immediate': return true;
    case 'after-all': return allSubmitted || finished;
    case 'after-finish': return finished;
    default: throw Error('答え合わせのタイミングを確認してください。');
  }
}

export function answerState({submitted, viewed, evaluated}, open) {
  const canReveal = submitted && open;
  const shown = canReveal && viewed;
  return {
    submitted, canReveal, shown,
    needsEvaluation: shown && !evaluated,
    ready: submitted && (!open || (shown && evaluated))
  };
}

// An item can advance before feedback is released. Once review opens it
// becomes pending again until every answer has been viewed and evaluated.
export function sessionProgress(items, policy) {
  const inputs = items.flatMap(item => item.fields);
  const total = inputs.length;
  const submitted = inputs.filter(input => input.submitted).length;
  const allSubmitted = total > 0 && submitted === total;
  const open = reviewOpen({...policy, allSubmitted});
  const states = new Map(inputs.map(input => [input.key, answerState(input,open)]));
  if (states.size !== total) throw Error('回答欄の識別子が重複しています。');
  const ready = item => item.fields.every(field => states.get(field.key).ready);
  const firstUnseen = items.find(item => item.fields.some(({key}) => {
    const state = states.get(key);
    return state.submitted && !state.shown;
  }));
  function nextItem(currentId) {
    const index = items.findIndex(item => item.id === currentId);
    if (index < 0 || !ready(items[index])) return null;
    for (let offset = 1; offset < items.length; offset++) {
      const position = (index + offset) % items.length;
      if (!ready(items[position])) return {id:items[position].id, wrapped:position < index};
    }
    return null;
  }
  return {
    total, submitted, allSubmitted, states, nextItem,
    firstUnseenId:firstUnseen?.id,
    evaluated:allSubmitted && inputs.every(input => input.evaluated),
    reviewed:allSubmitted && open && items.every(ready)
  };
}
