'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';

type Follower = {
  id: string;
  full_name: string | null;
  username: string;
  avatar_url: string | null;
};

export default function FollowersList({ count, followers }: { count: number; followers: Follower[] }) {
  const [open, setOpen] = useState(false);

  return (
    <section className="public-followers-panel">
      <button
        type="button"
        className="public-profile-followers"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls="public-followers-list"
      >
        <strong>{count.toLocaleString('es-MX')}</strong>
        <span>seguidores</span>
        <span aria-hidden="true" className="public-followers-chevron">{open ? '−' : '+'}</span>
      </button>
      {open && (
        <div id="public-followers-list" className="public-followers-list">
          <h2>Seguidores</h2>
          {followers.length === 0 ? (
            <p className="public-followers-empty">No hay seguidores con perfil público para mostrar.</p>
          ) : (
            <ul>
              {followers.map((follower) => (
                <li key={follower.id}>
                  <Link href={`/perfil/${encodeURIComponent(follower.username)}`} className="public-follower-link">
                    {follower.avatar_url ? (
                      <Image src={follower.avatar_url} alt={`Foto de ${follower.full_name || follower.username}`} width={40} height={40} unoptimized />
                    ) : (
                      <span className="public-follower-avatar-fallback">{(follower.full_name || follower.username).trim().slice(0, 1).toUpperCase()}</span>
                    )}
                    <span>
                      <strong>{follower.full_name || follower.username}</strong>
                      <small>@{follower.username}</small>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <style>{`
        .public-followers-panel { margin: 0 auto 18px; width: fit-content; max-width: 100%; }
        .public-profile-followers { display:inline-flex; align-items:baseline; gap:6px; padding:8px 14px; border:0; border-radius:999px; background:#f1f4ec; color:#34402d; font-size:13px; cursor:pointer; }
        .public-profile-followers strong { font-size:17px; font-weight:800; color:#20271c; }
        .public-followers-chevron { margin-left:4px; font-weight:900; }
        .public-followers-list { width:min(340px, calc(100vw - 70px)); margin:10px auto 0; padding:14px; text-align:left; border:1px solid #e5e9df; border-radius:16px; background:#fff; }
        .public-followers-list h2 { margin:0 0 10px; font-size:13px; }
        .public-followers-list ul { list-style:none; padding:0; margin:0; display:grid; gap:10px; max-height:280px; overflow:auto; }
        .public-follower-link { display:flex; align-items:center; gap:10px; color:#20271c; text-decoration:none; }
        .public-follower-link img, .public-follower-avatar-fallback { width:40px; height:40px; border-radius:50%; object-fit:cover; flex-shrink:0; }
        .public-follower-avatar-fallback { display:grid; place-items:center; background:#e9eee0; color:#59634b; font-weight:800; }
        .public-follower-link strong, .public-follower-link small { display:block; }
        .public-follower-link strong { font-size:12px; }
        .public-follower-link small, .public-followers-empty { color:#858d7e; font-size:11px; }
        .public-followers-empty { margin:0; line-height:1.5; }
      `}</style>
    </section>
  );
}
