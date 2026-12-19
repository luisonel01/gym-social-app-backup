'use client';

import Image from 'next/image';
import { useCallback, useEffect, useMemo, useState } from 'react';

type ScreenItem = Record<string, unknown>;
type ScreenSection = { key: string; durationSeconds: number; items: ScreenItem[] };
type ScreenPayload = {
  success: boolean;
  disabled?: boolean;
  gym?: { id: string; name: string; timezone?: string };
  device?: { name: string };
  generatedAt?: string;
  refreshSeconds?: number;
  announcements?: Array<{ id: string; title: string; message: string; priority: number; duration_seconds: number; ends_at: string }>;
  sections?: ScreenSection[];
  emptyMessage?: string;
  error?: string;
};

const sectionTitles: Record<string, string> = {
  attending_now: 'ENTRENANDO AHORA',
  announcements: 'AVISOS DEL GIMNASIO',
  challenges: 'RETOS ACTIVOS',
  community_posts: 'COMUNIDAD',
  rankings: 'RANKINGS DEL MES',
  welcome: 'BIENVENIDO A GYM SOCIAL',
  quarterly_progress: 'PROGRESO DE LA COMUNIDAD',
  motivation: 'SIGUE AVANZANDO',
};

function formatTime(value: unknown) {
  if (typeof value !== 'string') return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
}

export default function ScreenPage() {
  const [payload, setPayload] = useState<ScreenPayload | null>(null);
  const [error, setError] = useState('');
  const [slideIndex, setSlideIndex] = useState(0);

  const loadContent = useCallback(async () => {
    const response = await fetch('/api/display/content', { cache: 'no-store' });
    const data = (await response.json()) as ScreenPayload;
    if (!response.ok) throw new Error(data.error || 'No se pudo cargar la pantalla.');
    setPayload(data);
    setError('');
  }, []);



  useEffect(() => {
    let active = true;

    const timer = window.setTimeout(() => {
      loadContent().catch((caught: unknown) => {
        if (active) {
          setError(
            caught instanceof Error
              ? caught.message
              : 'Pantalla sin vincular.'
          );
        }
      });
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [loadContent]);

  useEffect(() => {
    if (!payload || payload.disabled) return;
    const interval = window.setInterval(() => {
      loadContent().catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Error de actualización.'));
    }, (payload.refreshSeconds ?? 30) * 1000);
    return () => window.clearInterval(interval);
  }, [payload, loadContent]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      fetch('/api/display/heartbeat', { method: 'POST' }).catch(() => undefined);
    }, 12 * 60 * 60 * 1000);
    return () => window.clearInterval(interval);
  }, []);

  const slides = useMemo(() => payload?.sections ?? [], [payload]);
  const currentSlide = slides.length ? slides[slideIndex % slides.length] : null;
  const priorityAnnouncement = payload?.announcements?.find((item) => item.priority >= 1);

  useEffect(() => {
    if (!currentSlide) return;
    const timer = window.setTimeout(() => setSlideIndex((current) => (current + 1) % slides.length), currentSlide.durationSeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [currentSlide, slides.length]);

  if (!payload?.gym) {
    return (
      <main className="screen-pair-page">
        <div className="screen-pair-card">
          <div className="screen-brand-mark">GS</div>
          <p className="screen-eyebrow">GYM SOCIAL · DISPLAY</p>
          <h1>Vincula esta pantalla</h1>
          <p className="screen-muted">Genera un código temporal desde Administración → Pantallas del gimnasio e introdúcelo aquí.</p>
          <form method="get" action="/api/display/pair" className="screen-pair-form">
            <label htmlFor="screen-code">Código de vinculación</label>
            <input
  id="screen-code"
  name="code"
  type="text"
  inputMode="numeric"
  autoComplete="off"
  maxLength={8}
  defaultValue=""
  placeholder="00000000"
/>
            <button type="submit">Vincular pantalla</button>
          </form>
          {error && <p className="screen-error" role="alert">{error}</p>}
          <p className="screen-footnote">El código es temporal y se utiliza una sola vez.</p>
        </div>
      </main>
    );
  }

  if (payload.disabled) {
    return <main className="screen-disabled"><div><span>GYM SOCIAL</span><h1>Pantalla desactivada</h1><p>Solicita al administrador que vuelva a habilitarla.</p></div></main>;
  }

  return (
    <main className="gym-screen">
      <header className="gym-screen-header">
        <div><span className="gym-screen-brand">GYM SOCIAL</span><span className="gym-screen-gym">{payload.gym.name}</span></div>
        <div className="gym-screen-live"><span /> EN VIVO</div>
      </header>
      {priorityAnnouncement && (
        <aside className={`gym-screen-alert priority-${priorityAnnouncement.priority}`}>
          <strong>{priorityAnnouncement.priority === 2 ? 'AVISO URGENTE' : 'AVISO DEL GIMNASIO'}</strong>
          <span>{priorityAnnouncement.title}</span>
          {priorityAnnouncement.message && <p>{priorityAnnouncement.message}</p>}
        </aside>
      )}
      <section className="gym-screen-stage" aria-live="polite">
        {currentSlide ? <>
          <div className="gym-screen-section-label">{sectionTitles[currentSlide.key] ?? currentSlide.key.toUpperCase()}</div>
          <div className="gym-screen-content">
            {currentSlide.items.map((item, index) => <article className="gym-screen-item" key={String(item.id ?? `${currentSlide.key}-${index}`)}>
              {currentSlide.key === 'attending_now' && (
                <div className="gym-screen-attendee">
                  <div className="gym-screen-attendee-main">
                    {typeof item.avatarUrl === 'string' && item.avatarUrl ? (
                      <Image
                        src={item.avatarUrl}
                        alt={`Foto de ${String(item.name ?? 'socio')}`}
                        width={88}
                        height={88}
                        unoptimized
                        className="gym-screen-avatar-image"
                      />
                    ) : (
                      <span className="gym-screen-avatar">
                        {String(item.name ?? 'S').slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <div className="gym-screen-attendee-info">
                      <strong>{String(item.name ?? 'Socio')}</strong>
                      {typeof item.bio === 'string' && item.bio.trim() && (
                        <p className="gym-screen-attendee-bio">{item.bio}</p>
                      )}
                      {Array.isArray(item.activities) && item.activities.some(
                        (activity): activity is string => typeof activity === 'string' && activity.trim().length > 0
                      ) && (
                        <div className="gym-screen-attendee-activities" aria-label="Actividades personales">
                          {(item.activities as unknown[])
                            .filter((activity): activity is string => typeof activity === 'string' && activity.trim().length > 0)
                            .map((activity) => (
                              <span className="gym-screen-activity-tag" key={activity}>{activity}</span>
                            ))}
                        </div>
                      )}
                      <small>Desde {formatTime(item.since)}</small>
                    </div>
                  </div>
                  {typeof item.qrImageUrl === 'string' && item.qrImageUrl && (
                    <a
                      className="gym-screen-profile-qr"
                      href={typeof item.profileUrl === 'string' ? item.profileUrl : '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Abrir perfil público de ${String(item.name ?? 'socio')}`}
                    >
                      <Image
                        src={item.qrImageUrl}
                        alt={`Código QR del perfil de ${String(item.name ?? 'socio')}`}
                        width={104}
                        height={104}
                        unoptimized
                      />
                      <span>VER PERFIL</span>
                    </a>
                  )}
                </div>
              )}
              {currentSlide.key === 'announcements' && <><strong>{String(item.title ?? 'Aviso')}</strong><p>{String(item.message ?? '')}</p></>}
              {currentSlide.key === 'challenges' && <><strong>{String(item.title ?? 'Reto')}</strong><p>{String(item.description ?? '')}</p><small>Termina: {String(item.ends_at ?? '')}</small></>}
              {currentSlide.key === 'community_posts' && <><small>{String(item.author ?? 'Comunidad')}</small><p>{String(item.body ?? 'Nueva publicación')}</p></>}
              {currentSlide.key === 'rankings' && <><span className="gym-screen-rank">#{String(item.position ?? index + 1)}</span><strong>{String(item.name ?? 'Socio')}</strong><p>{String(item.exercise ?? '')} · {String(item.weightKg ?? '')} kg</p></>}
            </article>)}
          </div>
        </> : <div className="gym-screen-empty"><span>GYM SOCIAL</span><h1>{payload.emptyMessage ?? 'Entrena. Conecta. Supera tus límites.'}</h1></div>}
      </section>
      <footer className="gym-screen-footer"><span>ENTRENA · CONECTA · SUPERA</span><span>{new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</span></footer>
      {error && <div className="gym-screen-connection-warning">Problema de conexión. Reintentando…</div>}
      <style jsx global>{`
        .gym-screen-attendee {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 22px;
          width: 100%;
          min-width: 0;
        }
        .gym-screen-attendee-main {
          display: flex;
          align-items: center;
          gap: 20px;
          min-width: 0;
          flex: 1;
        }
        .gym-screen-avatar-image, .gym-screen-attendee .gym-screen-avatar {
  width: 110px;
  height: 150px;
  flex: 0 0 110px;
  border-radius: 10px;
  object-fit: cover;
  border: 3px solid #e8efda;
}
        .gym-screen-attendee-info {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 7px;
          min-width: 0;
        }
        .gym-screen-attendee-info strong {
          font-size: clamp(19px, 2.2vw, 30px);
        }
        .gym-screen-attendee-bio {
          margin: 0;
          max-width: 620px;
          color: #687064;
          font-size: clamp(12px, 1.2vw, 16px);
          line-height: 1.35;
          overflow-wrap: anywhere;
        }
        .gym-screen-attendee-info small {
          color: #8a9285;
          font-size: 12px;
        }
        .gym-screen-attendee-activities {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          max-width: 620px;
        }
        .gym-screen-activity-tag {
          display: inline-flex;
          align-items: center;
          padding: 5px 10px;
          border: 1px solid #e5eadc;
          border-radius: 999px;
          background: #f4f7ef;
          color: #58634b;
          font-size: clamp(10px, 0.95vw, 13px);
          font-weight: 700;
          line-height: 1.2;
        }
        .gym-screen-profile-qr {
          display: flex;
          flex: 0 0 116px;
          flex-direction: column;
          align-items: center;
          gap: 5px;
          padding: 6px;
          border: 1px solid #e6eadf;
          border-radius: 12px;
          background: #fff;
          color: #4f5b3d;
          text-decoration: none;
          font-size: 9px;
          font-weight: 900;
          letter-spacing: 1px;
        }
        .gym-screen-profile-qr img {
          display: block;
          width: 104px;
          height: 104px;
          object-fit: contain;
        }
        @media (max-width: 700px) {
          .gym-screen-attendee { gap: 10px; }
          .gym-screen-attendee-main { gap: 10px; }
          .gym-screen-avatar-image, .gym-screen-attendee .gym-screen-avatar {
            width: 78px;
            height: 106px;
            flex-basis: 78px;
          }
          .gym-screen-profile-qr { flex-basis: 82px; padding: 4px; font-size: 8px; }
          .gym-screen-profile-qr img { width: 72px; height: 72px; }
        }
      `}</style>
    </main>
  );
}
