export function actionById(actions, id) {
  return (actions || []).find((action) => action.id === id) || null
}

export function visibleAction(action) {
  if (!action) return false
  if (action.condition && !action.condition()) return false
  return true
}

export function compactHeaderActions(actions) {
  return ['copy-text']
    .map((id) => actionById(actions, id))
    .filter(visibleAction)
}

export function compactToolbarActions(actions) {
  return ['reply', 'prompt', 'save']
    .map((id) => actionById(actions, id))
    .filter(visibleAction)
}

export function compactOverflowFromMenu(menuActions) {
  return (menuActions || []).filter(visibleAction)
}
