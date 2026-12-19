import Link from 'next/link';
import Image from 'next/image';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import FollowersList from './FollowersList';

type PublicProfile = {
  id: string;
  full_name: string | null;
  username: string;
  bio: string | null;
  profile_visibility: string;
  avatar_path: string | null;
  social_links: Record<string, string> | null;
};

type PageProps = {
  params: Promise<{ username: string }>;
};

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase() || 'GS';
}

function socialUrl(platform: 'instagram' | 'tiktok', value: string | undefined) {
  const raw = value?.trim();
  if (!raw) return null;

  if (/^https:\/\/[^\s]+$/i.test(raw)) return raw;

  const handle = raw.replace(/^@/, '').replace(/^\/+|\/+$/g, '');
  if (!handle || /[\s/?#]/.test(handle)) return null;

  return platform === 'instagram'
    ? `https://www.instagram.com/${encodeURIComponent(handle)}/`
    : `https://www.tiktok.com/@${encodeURIComponent(handle)}`;
}

export default async function PublicProfilePage({ params }: PageProps) {
  const { username } = await params;
  const normalizedUsername = decodeURIComponent(username).trim().toLowerCase();

  let profile: PublicProfile | null = null;
  let avatarUrl: string | null = null;
  let followerCount = 0;
  let followers: Array<{ id: string; full_name: string | null; username: string; avatar_url: string | null }> = [];

  try {
    const supabase = await createServerSupabaseClient();
    const { data } = await supabase
      .from('profiles')
      .select('id,full_name,username,bio,profile_visibility,avatar_path,social_links')
      .eq('username', normalizedUsername)
      .eq('profile_visibility', 'public')
      .maybeSingle();

    profile = (data as PublicProfile | null) ?? null;

    if (profile) {
      const { data: countData, error: countError } = await supabase.rpc('get_public_follower_count', { p_profile_id: profile.id });
      if (countError) throw countError;
      followerCount = typeof countData === 'number' ? countData : Number(countData ?? 0);

      const { data: followerRows, error: followersError } = await supabase.rpc('get_public_followers', { p_profile_id: profile.id });
      if (followersError) throw followersError;
      followers = await Promise.all(((followerRows ?? []) as Array<{ follower_id: string; full_name: string | null; username: string; avatar_path: string | null }>).map(async (row) => {
        let signedAvatar: string | null = null;
        if (row.avatar_path) {
          const { data: signed } = await supabase.storage.from('profile-media').createSignedUrl(row.avatar_path, 60 * 30);
          signedAvatar = signed?.signedUrl ?? null;
        }
        return { id: row.follower_id, full_name: row.full_name, username: row.username, avatar_url: signedAvatar };
      }));
    }

    if (profile?.avatar_path) {
      const { data: avatar } = await supabase.storage
        .from('profile-media')
        .createSignedUrl(profile.avatar_path, 60 * 30);
      avatarUrl = avatar?.signedUrl ?? null;
    }
  } catch {
    // The public page intentionally falls back to the non-disclosing state.
  }

  if (!profile) {
    return (
      <main className="public-profile-page">
        <section className="public-profile-card public-profile-unavailable">
          <div className="public-profile-brand">
            <span className="public-profile-brand-mark">GS</span>
            <span>GYM SOCIAL</span>
          </div>
          <div className="public-profile-lock" aria-hidden="true">⌁</div>
          <p className="public-profile-eyebrow">PERFIL NO DISPONIBLE</p>
          <h1>Este perfil no es público</h1>
          <p className="public-profile-description">
            El perfil no existe o su configuración de privacidad no permite
            mostrarlo públicamente.
          </p>
          <Link className="public-profile-button" href="/">Ir a GYM SOCIAL</Link>
        </section>
        <footer className="public-profile-footer">ENTRENA · CONECTA · SUPERA TUS LÍMITES</footer>
        <style>{styles}</style>
      </main>
    );
  }

  const displayName = profile.full_name?.trim() || profile.username;
  const instagram = socialUrl('instagram', profile.social_links?.instagram);
  const tiktok = socialUrl('tiktok', profile.social_links?.tiktok);

  return (
    <main className="public-profile-page">
      <section className="public-profile-card">
        <div className="public-profile-brand">
          <span className="public-profile-brand-mark">GS</span>
          <span>GYM SOCIAL</span>
        </div>

        <div className="public-profile-avatar-wrap">
          {avatarUrl ? (
            <Image
              src={avatarUrl}
              alt={`Fotografía de ${displayName}`}
              width={144}
              height={144}
              unoptimized
              className="public-profile-avatar"
            />
          ) : (
            <div className="public-profile-avatar public-profile-avatar-fallback">
              {initials(displayName)}
            </div>
          )}
          <span className="public-profile-online-mark" aria-label="Miembro de GYM SOCIAL" />
        </div>

        <p className="public-profile-eyebrow">PERFIL DE ATLETA</p>
        <h1>{displayName}</h1>
        <p className="public-profile-username">@{profile.username}</p>
        <FollowersList count={followerCount} followers={followers} />

        {profile.bio?.trim() ? (
          <p className="public-profile-bio">{profile.bio.trim()}</p>
        ) : (
          <p className="public-profile-bio public-profile-bio-empty">
            Este atleta todavía no ha agregado una descripción.
          </p>
        )}

        {(instagram || tiktok) && (
          <nav className="public-profile-socials" aria-label="Redes sociales">
            {instagram && (
              <a href={instagram} target="_blank" rel="noopener noreferrer">
                Instagram <span aria-hidden="true">↗</span>
              </a>
            )}
            {tiktok && (
              <a href={tiktok} target="_blank" rel="noopener noreferrer">
                TikTok <span aria-hidden="true">↗</span>
              </a>
            )}
          </nav>
        )}

        <div className="public-profile-divider" />
        <p className="public-profile-signoff">ENTRENA CON PROPÓSITO.</p>
        <p className="public-profile-powered">Parte de la comunidad GYM SOCIAL</p>
      </section>
      <footer className="public-profile-footer">ENTRENA · CONECTA · SUPERA TUS LÍMITES</footer>
      <style>{styles}</style>
    </main>
  );
}

const styles = `
  .public-profile-page {
    min-height: 100vh; padding: 34px 18px; display: flex; flex-direction: column;
    align-items: center; justify-content: center; gap: 22px;
    background: radial-gradient(circle at 50% 0%, #f2f5e9 0, #f7f8f5 42%, #eef0eb 100%);
    color: #1c211b; font-family: Arial, Helvetica, sans-serif;
  }
  .public-profile-card {
    width: min(100%, 460px); padding: 30px 28px 27px; text-align: center;
    background: rgba(255,255,255,.96); border: 1px solid #e5e9df;
    border-radius: 25px; box-shadow: 0 18px 60px rgba(28,36,22,.08);
  }
  .public-profile-brand { display:flex; align-items:center; justify-content:center; gap:9px;
    font-size:11px; font-weight:900; letter-spacing:2px; }
  .public-profile-brand-mark { display:grid; place-items:center; width:30px; height:30px;
    border-radius:9px; background:#d7f36b; color:#1b2114; font-size:11px; letter-spacing:-.5px; }
  .public-profile-avatar-wrap { position:relative; width:144px; height:144px; margin:34px auto 19px; }
  .public-profile-avatar { display:block; width:144px; height:144px; object-fit:cover;
    border-radius:50%; border:5px solid #f1f4e9; box-shadow:0 0 0 1px #e2e8d7; }
  .public-profile-avatar-fallback { display:grid; place-items:center; background:#e9eee0;
    color:#59634b; font-size:37px; font-weight:900; }
  .public-profile-online-mark { position:absolute; right:5px; bottom:7px; width:20px; height:20px;
    border:4px solid white; border-radius:50%; background:#d7f36b; }
  .public-profile-eyebrow { margin:0; color:#8a9382; font-size:9px; font-weight:900; letter-spacing:2px; }
  .public-profile-card h1 { margin:9px 0 4px; font-size:clamp(25px,6vw,33px);
    line-height:1.1; letter-spacing:-1.1px; font-weight:850; }
  .public-profile-followers { display: inline-flex; align-items: baseline; gap: 6px; margin: 0 0 18px; padding: 8px 14px; border-radius: 999px; background: #f1f4ec; color: #34402d; font-size: 13px; }
  .public-profile-followers strong { font-size: 17px; font-weight: 800; color: #20271c; }
  .public-profile-username { margin:0; color:#8a9285; font-size:12px; }
  .public-profile-bio { max-width:340px; margin:22px auto 0; color:#50594c;
    font-size:13px; line-height:1.7; white-space:pre-wrap; overflow-wrap:anywhere; }
  .public-profile-bio-empty { color:#92998e; font-style:italic; }
  .public-profile-socials { display:flex; justify-content:center; flex-wrap:wrap; gap:9px; margin-top:22px; }
  .public-profile-socials a { display:inline-flex; align-items:center; gap:8px; padding:10px 15px;
    border:1px solid #e5e9df; border-radius:999px; color:#343c2e; text-decoration:none;
    font-size:11px; font-weight:800; background:#fbfcf9; }
  .public-profile-socials a:hover { border-color:#c6d98a; background:#f7faed; }
  .public-profile-divider { height:1px; background:#edf0e9; margin:27px 0 17px; }
  .public-profile-signoff { margin:0; color:#4d583b; font-size:9px; font-weight:900; letter-spacing:1.7px; }
  .public-profile-powered { margin:8px 0 0; color:#a0a69b; font-size:10px; }
  .public-profile-footer { color:#9ba294; font-size:8px; font-weight:800; letter-spacing:1.7px; text-align:center; }
  .public-profile-unavailable { padding-top:27px; padding-bottom:32px; }
  .public-profile-lock { display:grid; place-items:center; width:58px; height:58px; margin:38px auto 20px;
    border-radius:18px; background:#f0f3e9; color:#69764d; font-size:31px; }
  .public-profile-unavailable h1 { margin-top:10px; font-size:25px; }
  .public-profile-description { max-width:320px; margin:12px auto 22px; color:#737c6d; font-size:12px; line-height:1.65; }
  .public-profile-button { display:inline-flex; justify-content:center; padding:12px 20px; border-radius:999px;
    background:#d7f36b; color:#202719; text-decoration:none; font-size:11px; font-weight:900; }
  @media (max-width:480px) {
    .public-profile-page { padding:20px 13px; }
    .public-profile-card { padding:25px 20px 23px; border-radius:21px; }
  }
`;
