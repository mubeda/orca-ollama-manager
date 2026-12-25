const root = document.querySelector('#app')

function render() {
  const focused = document.activeElement
  const talking = shownServer()
  const row = focused.closest('#app li')
  const near = [row, row?.nextElementSibling, row?.previousElementSibling, focused.closest('#app section'), root]
  if (talking) beforeChat(talking)
  morph(root, el('div', { id: 'app' }, talking ? chatView(talking) : [
    pageHead(),
    el('main', {},
      app.offline && notice(TEXT.offline),
      app.state?.problem && notice(app.state.problem),
      app.state ? [serverSection(), offerSection(), operationSection(), serverContent()] : skeleton(3, TEXT.loading))]))
  if (talking) afterChat(talking)
  // What had the focus can be gone, so that it goes to what is next to it. While a server's lists are read, that is their section.
  if (!focused.isConnected) {
    const next = root.querySelector(focused.type === 'submit' ? '.chat-field button' : '.chat textarea') ?? near.find(node => node?.isConnected && (node.matches('[tabindex]') || node.querySelector('button')))
    ;(next.querySelector('button') ?? next).focus({ preventScroll: next.matches('textarea') })
  }
  updateOverlays()
}

app.on(followChat)
app.on(render)
app.on(() => {
  const news = [serverNews(), operationNews()].filter(Boolean).join(' ')
  if (news) say(news)
})
render()
stayPresent(page)
followState()
