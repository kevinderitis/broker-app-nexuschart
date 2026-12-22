import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, setAccessToken, setDemoSession } from '../auth';

export default function DemoExchangePage() {
  const { token: tokenParam = '' } = useParams();
  const [search] = [new URLSearchParams(window.location.search)];
  const token = tokenParam || search.get('demo') || '';
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function run() {
      try {
        const { data } = await api.post('/demo/access/exchange', { token, kind: 'CRM' });
        if (!active) return;
        setAccessToken(data.accessToken);
        setDemoSession({
          token: data.accessToken,
          demoSessionId: data.demo.id,
          name: data.demo.name,
          kind: data.demo.linkKind,
          expiresAt: data.demo.expiresAt ?? null,
          role: 'MANAGER',
          email: 'demo.manager@nexuschart.local',
        } as any);
        // Full reload so App session bootstrap picks up demo localStorage.
        window.location.replace('/');
      } catch (e: any) {
        if (!active) return;
        const code = e?.response?.data?.code || 'DEMO_LINK_INVALID';
        const messages: Record<string, string> = {
          DEMO_EXPIRED: 'This demo has expired.',
          DEMO_REVOKED: 'This demo was revoked.',
          DEMO_LINK_REVOKED: 'This demo link was revoked.',
          DEMO_LINK_INVALID: 'This demo link is invalid.',
          DEMO_DISABLED: 'Demos are disabled.',
          DEMO_RATE_LIMITED: 'Too many attempts. Try again in a moment.',
        };
        setError(messages[code] || 'Could not open demo.');
      }
    }
    if (token) void run();
    else setError('Demo token is missing.');
    return () => { active = false; };
  }, [token, navigate]);

  return (
    <main className="auth-screen">
      <section className="auth-card">
        <p className="eyebrow">DEMO</p>
        <h1>{error ? 'Could not open demo' : 'Opening demo…'}</h1>
        <p className="subtle">{error ?? 'Validating the link and preparing the environment.'}</p>
        {error && <a className="primary-button link-button" href="/login">Ir al login</a>}
      </section>
    </main>
  );
}
