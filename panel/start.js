const root = document.querySelector('#app')

function render() {
  morph(root, el('div', { id: 'app' },
    pageHead(),
    el('main', {},
      app.offline && notice(TEXT.offline),
      app.state?.problem && notice(app.state.problem),
      app.state ? [serverSection(), serverContent()] : skeleton(3))))
  updateOverlays()
}

app.on(render)
render()
const page = `${Date.now()} ${Math.random()}` // crypto.randomUUID is missing where Orca is served over plain http
stayPresent(page)
stayPresent(page)
followState()
