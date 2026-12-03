import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {installAuthenticatedFetch, rememberCampaignFromUrl} from './lib/api';
import './index.css';

installAuthenticatedFetch();
// A marketing campaign link (?utm_campaign=…) credits the sign-up that follows (Admin → Marketing).
rememberCampaignFromUrl();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
