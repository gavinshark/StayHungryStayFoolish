import { useState } from 'react'

function App() {
  const [greeted, setGreeted] = useState(false)

  return (
    <div className="container">
      <h1>Hello World</h1>
      <button
        type="button"
        className="greet-button"
        onClick={() => setGreeted((v) => !v)}
        aria-pressed={greeted}
      >
        Say Hello
      </button>
      {greeted && <p className="greeting">👋 Hello! Welcome to this little web app.</p>}
    </div>
  )
}

export default App
