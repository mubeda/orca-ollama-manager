const root = document.querySelector('#app')

function render() {
  const focused = document.activeElement
  const row = focused.closest('#app li')
  const near = [row, row?.nextElementSibling, row?.previousElementSibling, focused.closest('#app section'), root]
  morph(root, el('div', { id: 'app' },
    pageHead(),
    el('main', {},
      app.offline && notice(TEXT.offline),
      app.state?.problem && notice(app.state.problem),
      app.state ? [serverSection(), operationSection(), serverContent()] : skeleton(3, TEXT.loading))))
  // What had the focus can be gone, so that it goes to what is next to it. While a server's lists are read, that is their section.
  if (!focused.isConnected) {
    const next = near.find(node => node?.isConnected && (node.matches('[tabindex]') || node.querySelector('button')))
    ;(next.querySelector('button') ?? next).focus()
  }
  updateOverlays()
}

app.on(render)
app.on(() => {
  const news = [serverNews(), operationNews()].filter(Boolean).join(' ')
  if (news) say(news)
})
render()
const page = `${Date.now()} ${Math.random()}` // crypto.randomUUID is missing where Orca is served over plain http
stayPresent(page)
stayPresent(page)
followState()
