import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, setAccessToken, setDemoSession } from '../auth';

export default function DemoExchangePage() {
  const { token = '' } = useParams();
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
          DEMO_EXPIRED: 'Este demo expiró.',
          DEMO_REVOKED: 'Este demo fue revocado.',
          DEMO_LINK_REVOKED: 'Este link de demo fue revocado.',
          DEMO_LINK_INVALID: 'El link de demo es inválido.',
          DEMO_DISABLED: 'Los demos están deshabilitados.',
          DEMO_RATE_LIMITED: 'Demasiados intentos. Probá de nuevo en un momento.',
        };
        setError(messages[code] || 'No se pudo abrir el demo.');
      }
    }
    if (token) void run();
    else setError('Falta el token del demo.');
    return () => { active = false; };
  }, [token, navigate]);

  return (
    <main className="auth-screen">
      <section className="auth-card">
        <p className="eyebrow">DEMO</p>
        <h1>{error ? 'No se pudo abrir el demo' : 'Abriendo demo…'}</h1>
        <p className="subtle">{error ?? 'Estamos validando el link y preparando el entorno.'}</p>
        {error && <a className="primary-button link-button" href="/login">Ir al login</a>}
      </section>
    </main>
  );
}
