'use client';

import { useState } from 'react';
import Image from 'next/image';

type Profile = {
  id: string;
  full_name: string;
  username: string;
  bio: string;
  avatar_url?: string;
  social_links?: Record<string, string>;
  activities?: string[];
  profile_visibility: string;
  show_challenges?: boolean;
  show_rankings?: boolean;
};
export type ProfileFollower = {
  id: string;
  full_name: string | null;
  username: string;
  avatar_url: string | null;
};
type ProfilePost = {
  id: string;
  body: string;
  media_type: string | null;
  media_url?: string;
  created_at: string;
};
type Session = { id: string; valid_session: boolean; duration_minutes: number | null };
type Lift = { id: string; exercise: string; category: string; weight_kg: number; submitted_at: string };
type Challenge = { id: string; title: string; description: string; starts_at: string; ends_at: string; reward: string | null; status: string };

type Props = {
  profile: Profile | null;
  followerCount: number;
  followers: ProfileFollower[];
  posts: ProfilePost[];
  sessions: Session[];
  lifts: Lift[];
  challenges: Challenge[];
  activities: string[];
  showChallenges: boolean;
  showRankings: boolean;
  onEdit: () => void;
  onOpenProfile: (profileId: string) => void | Promise<void>;
};

function initials(name: string) {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'GS';
}
function dateLabel(value: string) {
  return new Date(value).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function ProfileOverviewSection({ profile, followerCount, followers, posts, sessions, lifts, challenges, activities, showChallenges, showRankings, onEdit, onOpenProfile }: Props) {
  const [followersOpen, setFollowersOpen] = useState(false);
  if (!profile) return <section className="card"><p className="empty">No se pudo cargar tu perfil.</p></section>;
  const validSessions = sessions.filter((session) => session.valid_session).length;
  const displayName = profile.full_name?.trim() || profile.username;
  const social = profile.social_links ?? {};

  return (
    <div className="profile-overview">
      <header className="profile-hero card">
        <div className="profile-hero-top">
          <div className="profile-avatar-large">
            {profile.avatar_url ? <Image src={profile.avatar_url} alt={`Foto de ${displayName}`} width={104} height={104} unoptimized /> : <span>{initials(displayName)}</span>}
          </div>
          <div className="profile-identity">
            <span className="eyebrow">TU IDENTIDAD EN GYM SOCIAL</span>
            <h1>{displayName}</h1>
            <p>@{profile.username}</p>
            <span className="profile-privacy">{profile.profile_visibility === 'public' ? 'Perfil público' : profile.profile_visibility === 'private' ? 'Perfil privado' : 'Visible para miembros'}</span>
          </div>
          <button type="button" className="btn btn-lime profile-edit-button" onClick={onEdit}>Editar perfil</button>
        </div>
        {profile.bio?.trim() ? <p className="profile-bio">{profile.bio.trim()}</p> : <p className="profile-bio profile-muted">Agrega una descripción para que la comunidad te conozca.</p>}
        <div className="profile-social-row">
          {social.instagram && <a href={/^https:\/\//i.test(social.instagram) ? social.instagram : `https://www.instagram.com/${encodeURIComponent(social.instagram.replace(/^@/, ''))}/`} target="_blank" rel="noopener noreferrer">Instagram ↗</a>}
          {social.tiktok && <a href={/^https:\/\//i.test(social.tiktok) ? social.tiktok : `https://www.tiktok.com/@${encodeURIComponent(social.tiktok.replace(/^@/, ''))}`} target="_blank" rel="noopener noreferrer">TikTok ↗</a>}
        </div>
        <div className="profile-metrics">
          <button type="button" className="profile-metric profile-followers-trigger" onClick={() => setFollowersOpen((value) => !value)} aria-expanded={followersOpen}>
            <strong>{followerCount.toLocaleString('es-MX')}</strong><span>Seguidores</span>
          </button>
          <div className="profile-metric"><strong>{validSessions}</strong><span>Sesiones válidas</span></div>
          {showRankings && <div className="profile-metric"><strong>{lifts.length}</strong><span>Marcas verificadas</span></div>}
          {showChallenges && <div className="profile-metric"><strong>{challenges.length}</strong><span>Retos activos</span></div>}
        </div>
        {followersOpen && <section className="profile-followers-list" aria-label="Lista de seguidores">
          <div className="profile-section-heading"><h2>Seguidores</h2><span>{followers.length} perfiles públicos</span></div>
          {followers.length === 0 ? <p className="profile-muted">No hay seguidores con perfil público para mostrar.</p> : <ul>
            {followers.map((follower) => <li key={follower.id}>
              <button type="button" onClick={() => void onOpenProfile(follower.id)} className="profile-follower-item">
                {follower.avatar_url ? <Image src={follower.avatar_url} alt="" width={42} height={42} unoptimized /> : <span className="profile-follower-fallback">{initials(follower.full_name || follower.username)}</span>}
                <span><strong>{follower.full_name || follower.username}</strong><small>@{follower.username}</small></span>
              </button>
            </li>)}
          </ul>}
          {followers.length < followerCount && <p className="profile-muted profile-privacy-note">El total también incluye seguidores que mantienen su perfil privado.</p>}
        </section>}
      </header>

      <section className="card profile-section-card">
        <div className="profile-section-heading"><div><span className="eyebrow">TU PERFIL</span><h2>Actividades e intereses</h2></div></div>
        {activities.length ? <div className="profile-chip-list">{activities.map((activity) => <span key={activity}>{activity}</span>)}</div> : <p className="profile-muted">Todavía no has agregado actividades. Puedes hacerlo desde Editar perfil.</p>}
      </section>

      <section className="card profile-section-card">
        <div className="profile-section-heading"><div><span className="eyebrow">COMUNIDAD</span><h2>Mi galería</h2><p>Publicaciones que has compartido en este gimnasio.</p></div><span className="profile-section-count">{posts.length}</span></div>
        {posts.length ? <div className="profile-gallery">{posts.map((post) => <article className="profile-gallery-item" key={post.id}>
          {post.media_url ? post.media_type === 'video' ? <video src={post.media_url} controls playsInline preload="metadata" /> : <Image src={post.media_url} alt="Publicación de tu galería" width={600} height={600} unoptimized /> : <div className="profile-gallery-text">{post.body || 'Publicación'}</div>}
          {post.body && post.media_url && <p>{post.body}</p>}
          <small>{dateLabel(post.created_at)}</small>
        </article>)}</div> : <p className="profile-muted">Todavía no has compartido publicaciones en este gimnasio.</p>}
      </section>


{showChallenges && (
      <section className="card profile-section-card">
        <div className="profile-section-heading"><div><span className="eyebrow">PROGRESO</span><h2>Retos en los que participas</h2></div><span className="profile-section-count">{challenges.length}</span></div>
        {challenges.length ? <div className="profile-challenge-grid">{challenges.map((challenge) => <article className="profile-challenge" key={challenge.id}>
          <span className="profile-challenge-status">Participando</span><h3>{challenge.title}</h3><p>{challenge.description || 'Reto del gimnasio.'}</p><small>Termina {dateLabel(challenge.ends_at)}</small>{challenge.reward && <strong className="profile-reward">Recompensa: {challenge.reward}</strong>}
        </article>)}</div> : <p className="profile-muted">Aún no participas en retos de este gimnasio.</p>}
      </section>
      )}

{showRankings && (
      <section className="card profile-section-card">
        <div className="profile-section-heading"><div><span className="eyebrow">COMPETENCIA</span><h2>Mis marcas verificadas</h2></div><span className="profile-section-count">{lifts.length}</span></div>
        {lifts.length ? <div className="profile-lift-list">{lifts.slice(0, 6).map((lift) => <div className="profile-lift-row" key={lift.id}><span className="profile-lift-icon">↗</span><div><strong>{lift.exercise}</strong><small>{lift.category} · {dateLabel(lift.submitted_at)}</small></div><b>{Number(lift.weight_kg).toLocaleString('es-MX')} kg</b></div>)}</div> : <p className="profile-muted">Todavía no tienes marcas verificadas en el gimnasio seleccionado.</p>}
      </section>
      )}

      <style>{`
        .profile-overview{display:grid;gap:14px}.profile-hero{padding:clamp(18px,3vw,28px)}
        .profile-hero-top{display:flex;align-items:center;gap:18px;flex-wrap:wrap}.profile-avatar-large{width:104px;height:104px;flex:0 0 104px;border-radius:50%;overflow:hidden;background:#edf1e6;display:grid;place-items:center;color:#526044;font-size:30px;font-weight:900;border:4px solid #f1f4e9}.profile-avatar-large img{width:100%;height:100%;object-fit:cover}.profile-identity{flex:1;min-width:180px}.profile-identity h1{font-size:clamp(24px,4vw,34px);margin:5px 0 2px;letter-spacing:-1px}.profile-identity p{margin:0;color:#818a7b;font-size:12px}.profile-privacy{display:inline-block;margin-top:8px;padding:5px 9px;border-radius:999px;background:#f1f4ec;color:#68745a;font-size:10px;font-weight:700}.profile-edit-button{white-space:nowrap}.profile-bio{margin:18px 0 0;color:#4d5747;font-size:13px;line-height:1.6;white-space:pre-wrap}.profile-muted{color:#879080;font-size:12px;line-height:1.6}.profile-social-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:13px}.profile-social-row a{font-size:11px;font-weight:800;color:#49563a;text-decoration:none;padding:7px 11px;border:1px solid #e5e9df;border-radius:999px}.profile-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-top:20px;padding-top:16px;border-top:1px solid #edf0e9}.profile-metric{display:flex;flex-direction:column;align-items:center;gap:4px;padding:8px 4px;background:transparent;border:0;color:inherit}.profile-metric strong{font-size:20px;font-weight:900}.profile-metric span{font-size:10px;color:#828b7b}.profile-followers-trigger{cursor:pointer;border-radius:12px}.profile-followers-trigger:hover{background:#f6f8f2}.profile-followers-list{margin-top:14px;padding:14px;border:1px solid #e7ebdf;border-radius:15px;background:#fbfcf9}.profile-section-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}.profile-section-heading h2{margin:3px 0 0;font-size:17px}.profile-section-heading p{margin:5px 0 0;color:#858d7f;font-size:11px}.profile-section-heading>span,.profile-section-count{font-size:11px;color:#7c8671}.profile-followers-list ul{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px}.profile-follower-item{display:flex;align-items:center;gap:10px;width:100%;padding:7px;border:0;border-radius:10px;background:transparent;text-align:left;cursor:pointer;color:#293123}.profile-follower-item:hover{background:#f0f4e8}.profile-follower-item img,.profile-follower-fallback{width:42px;height:42px;border-radius:50%;object-fit:cover;flex-shrink:0}.profile-follower-fallback{display:grid;place-items:center;background:#e8eddf;color:#59654b;font-size:13px;font-weight:800}.profile-follower-item strong,.profile-follower-item small{display:block}.profile-follower-item strong{font-size:11px}.profile-follower-item small{font-size:10px;color:#899181;margin-top:3px}.profile-privacy-note{margin:12px 0 0;font-size:10px}.profile-section-card{padding:20px}.profile-chip-list{display:flex;gap:8px;flex-wrap:wrap}.profile-chip-list span{padding:8px 12px;border-radius:999px;background:#f1f4ec;color:#536044;font-size:11px;font-weight:700}.profile-challenge-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px}.profile-challenge{padding:14px;border:1px solid #e8ecdf;border-radius:13px;background:#fcfdfb}.profile-challenge-status{font-size:9px;text-transform:uppercase;letter-spacing:1px;color:#74834f;font-weight:900}.profile-challenge h3{margin:8px 0 5px;font-size:14px}.profile-challenge p{margin:0 0 10px;color:#737d6d;font-size:11px;line-height:1.5}.profile-challenge small,.profile-reward{display:block;color:#858d7f;font-size:10px}.profile-reward{margin-top:7px;color:#596b37}.profile-lift-list{display:grid;gap:0}.profile-lift-row{display:flex;align-items:center;gap:11px;padding:11px 0;border-bottom:1px solid #eef1e9}.profile-lift-row:last-child{border-bottom:0}.profile-lift-icon{width:34px;height:34px;border-radius:10px;background:#f0f4e8;display:grid;place-items:center;color:#66764a;font-weight:900}.profile-lift-row div{flex:1}.profile-lift-row strong,.profile-lift-row small{display:block}.profile-lift-row strong{font-size:12px}.profile-lift-row small{margin-top:4px;font-size:10px;color:#8a9283}.profile-lift-row>b{font-size:14px;white-space:nowrap}.profile-gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(145px,1fr));gap:10px}.profile-gallery-item{min-width:0;border:1px solid #e9ede4;border-radius:12px;overflow:hidden;background:#fff}.profile-gallery-item img,.profile-gallery-item video{display:block;width:100%;aspect-ratio:1/1;object-fit:cover;background:#f0f2ec}.profile-gallery-item p{margin:8px 9px 0;font-size:10px;line-height:1.4;color:#596251;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.profile-gallery-item small{display:block;padding:8px 9px;color:#92998c;font-size:9px}.profile-gallery-text{min-height:120px;padding:14px;display:grid;place-items:center;text-align:center;color:#596251;font-size:11px;line-height:1.5;background:#f7f9f3;overflow-wrap:anywhere}
        @media(max-width:620px){.profile-hero-top{align-items:flex-start}.profile-edit-button{width:100%}.profile-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.profile-avatar-large{width:82px;height:82px;flex-basis:82px}.profile-avatar-large img{width:100%;height:100%}.profile-section-card{padding:16px}}
      `}</style>
    </div>
  );
}
