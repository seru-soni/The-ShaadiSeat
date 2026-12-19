import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './styles/tokens.css';
import './styles/reset.css';
import './styles/animations.css';
import './styles/global.css';
import { AuthProvider } from './context/AuthContext';
import { EventProvider } from './context/EventContext';
import { GuestProvider } from './context/GuestContext';
import { SeatingProvider } from './context/SeatingContext';
import { AssistantProvider } from './context/AssistantContext';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <EventProvider>
          <GuestProvider>
            <SeatingProvider>
              <AssistantProvider>
                <App />
              </AssistantProvider>
            </SeatingProvider>
          </GuestProvider>
        </EventProvider>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
