import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import SignIn from "./SignIn";
import App from './App.jsx'

try {
  if (localStorage.getItem('forensight-theme') === 'dark') document.documentElement.dataset.theme = 'dark'
} catch { /* The light theme is available without storage. */ }

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <SignIn>{(user, signOut, sessionMessage) => <App user={user} signOut={signOut} sessionMessage={sessionMessage} />}</SignIn>
  </StrictMode>,
)
