import { useEffect } from 'react';
import { apiRequest } from './api.js';
import { useAuth } from './auth.jsx';

export function useToolUsage(toolKey) {
  const { auth } = useAuth();
  useEffect(() => {
    if (!auth?.token || !toolKey) return;
    apiRequest('/api/usage/tools', {
      method: 'POST',
      token: auth.token,
      body: { toolKey, count: 1 },
    }).catch(() => null);
  }, [auth, toolKey]);
}
