import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from "./auth";

export function useDemoAccess() {
  const [status, setStatus] = useState<{ kind?: 'CRM' | 'PORTAL'; remainingSeconds?: number; demoName?: string; status?: string } | null>(null);
  const [exchanging, setExchanging] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const tokenFromUrl = searchParams.get('token');

  useEffect(() => {
    if (tokenFromUrl) {
      exchangeDemoToken(tokenFromUrl);
    }
  }, [tokenFromUrl]);

  async function exchangeDemoToken(token: string) {
    setExchanging(true);
    try {
      const res = await api.post('/demo/access/exchange', { token, kind: searchParams.get('kind') || 'PORTAL' }, {
        headers: { 'Content-Type': 'application/json' }
      });
      const data = res.data;
      // Store the access token and demo info
      localStorage.setItem('demo_access_token', data.accessToken);
      localStorage.setItem('demo_session_id', data.demo.id);
      localStorage.setItem('demo_kind', data.demo.linkKind);
      setStatus({
        kind: data.demo.linkKind,
        remainingSeconds: data.demo.remainingSeconds,
        demoName: data.demo.name,
        status: data.demo.status,
      });
      // Navigate to appropriate route
      navigate('/');
    } catch (e: any) {
      const code = e.response?.data?.code || 'DEMO_LINK_INVALID';
      // Handle different error codes
      if (code === 'DEMO_EXPIRED') {
        // Show expired screen
        setStatus(null);
        navigate('/demo/expired');
      } else if (code === 'DEMO_REVOKED') {
        setStatus(null);
        navigate('/demo/revoked');
      } else {
        setStatus(null);
        navigate('/demo/invalid');
      }
    } finally {
      setExchanging(false);
    }
  }

  function logout() {
    localStorage.removeItem('demo_access_token');
    localStorage.removeItem('demo_session_id');
    localStorage.removeItem('demo_kind');
    api.post('/demo/access/logout', {}, {
      headers: { 'Content-Type': 'application/json' }
    }).catch(() => {});
    navigate('/demo/exchange');
  }

  return { status, exchanging, logout, remainingSeconds: status?.remainingSeconds, demoName: status?.demoName, kind: status?.kind };
}
