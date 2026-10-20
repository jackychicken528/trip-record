import React from 'react'
import ReactDOM from 'react-dom/client'
import App from '@/App.jsx'
import '@/index.css'
import { preparePwa } from '@/lib/pwa'

preparePwa()

ReactDOM.createRoot(document.getElementById('root')).render(
  <App />
)
