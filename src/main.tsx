import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './lib/fonts'
import './index.css'
import App from './App'
import { AuthProvider } from './lib/auth'
import { MessagingProvider } from './lib/messaging'
import { ToastProvider } from './components/ui'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <MessagingProvider>
          <ToastProvider>
            <App />
          </ToastProvider>
        </MessagingProvider>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
)
