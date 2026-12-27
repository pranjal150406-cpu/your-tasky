import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import BrokenPage from './components/BrokenPage';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
// At the start: it keeps the browser's "can be installed" offer, which may come before anything is on the screen
// (the sidebar's "Install app" button uses it later).
import './services/install';
import { watchAppErrors } from './services/appErrors';
import { keepAppOnDevice } from './services/keepApp';
import './styles.css';

watchAppErrors();
keepAppOnDevice();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrokenPage>
      <ThemeProvider>
        <AuthProvider>
          {/* useTransitions={false}: show the new page at once (not in a delayed React transition),
              so the Personal/Team switch's circle animation can capture it. */}
          <BrowserRouter useTransitions={false}>
            <App />
          </BrowserRouter>
        </AuthProvider>
      </ThemeProvider>
    </BrokenPage>
  </StrictMode>,
);
