import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'   // Inter empaquetada: funciona sin internet (Offline-First)
import './index.css'
import App from './App.jsx'
import { protegerVentanas } from './ui/ventanas.js'

protegerVentanas()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
