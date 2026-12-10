import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';
import { createQueryClient } from './app/queryClient';
import { router } from './app/router';
import { AuthProvider } from './auth/AuthProvider';
import { authSession } from './auth/session';
import './index.css';

// Phase 15: a work type changed by the owner arrives with the next user read (a token refresh,
// shared across tabs by the refresh lock).
const queryClient = createQueryClient(() => void authSession.refresh().catch(() => null));

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
