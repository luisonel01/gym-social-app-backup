'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';
import Image from 'next/image';
import ProfileOverviewSection, { type ProfileFollower } from '@/app/components/ProfileOverviewSection';
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';

type SupabaseClient = ReturnType<typeof createClient>;
type IsCurrentRequest = () => boolean;

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

// Supabase client is a module-level singleton; it does not need to live in React state.
const supabaseClient = isSupabaseConfigured() ? createClient() : null;
const INITIAL_CHALLENGE_START = new Date().toLocaleDateString('en-CA');
const INITIAL_CHALLENGE_END = (() => {
  const date = new Date();
  date.setDate(date.getDate() + 30);
  return date.toLocaleDateString('en-CA');
})();

type Gym = { id: string; name: string; slug: string; timezone?: string };
type Membership = { gym_id: string; role: string; status: string; gym: Gym };
type Profile = {
  id: string; full_name: string; username: string; bio: string; profile_visibility: string; avatar_path?: string | null; avatar_url?: string;
  social_links?: Record<string, string>; public_screen_opt_in?: boolean; activities?: string[]; show_challenges?: boolean; show_rankings?: boolean;
};
type FollowRequest = { gym_id: string; follower_id: string; followed_id: string; status: 'pending' | 'accepted' | 'rejected' | 'blocked' };
type FollowInboxItem = { gym_id: string; follower_id: string; followed_id: string; status: 'pending'; created_at: string; profile: Profile };
type FeedPost = {
  id: string; author_id: string; body: string; media_path: string | null; media_type: string | null;
  created_at: string; media_url?: string; author?: { full_name?: string; username?: string; avatar_path?: string | null; avatar_url?: string } | null;
  likes: number; liked: boolean;
};
type Ranking = { lift_id: string; user_id: string; exercise: string; category: string; best_weight_kg: number; video_path: string; video_url?: string; profile?: { full_name: string; username: string } };
type SessionRow = { id: string; entry_at: string; exit_at: string | null; duration_minutes: number | null; valid_session: boolean; session_status: 'open' | 'closed' | 'cancelled' };
type LiftRow = { id: string; exercise: string; category: string; weight_kg: number; video_path: string; video_url?: string; user_id: string; submitted_at: string; profile?: { full_name: string } | null };
type Challenge = { id: string; title: string; description: string; starts_at: string; ends_at: string; status: string; reward: string | null };
type GymMemberOption = { user_id: string; full_name: string; username: string };
type AccessMapping = { id: string; user_id: string; external_member_ref: string; status: 'active' | 'revoked'; full_name: string; username: string };
type OwnGymRequest = { id: string; gym_name: string; status: 'pending' | 'approved' | 'rejected'; created_at: string; review_note: string | null; gym_id: string | null };
type PlatformGymRequest = { request_id: string; requester_id: string; gym_name: string; gym_address: string; contact_phone: string; responsible_name: string; website_or_social: string | null; status: string; created_at: string; requester_name: string | null; requester_email: string | null };


type MembershipQueryRow = { gym_id: string; role: string; status: string; gyms: Gym | Gym[] | null };
type PostQueryRow = { id: string; author_id: string; body: string; media_path: string | null; media_type: string | null; created_at: string; profiles: FeedPost['author'] | FeedPost['author'][] | null };
type LikeQueryRow = { post_id: string; user_id?: string };
type RankingQueryRow = { lift_id: string; user_id: string; exercise: string; category: string; best_weight_kg: number; video_path: string };
type ProfileQueryRow = { id: string; full_name: string; username: string };
type LiftQueryRow = { id: string; exercise: string; category: string; weight_kg: number; video_path: string; user_id: string; submitted_at: string; profiles: { full_name: string } | { full_name: string }[] | null };
type UserIdQueryRow = { user_id: string };
type AccessMappingQueryRow = { id: string; user_id: string; external_member_ref: string; status: 'active' | 'revoked' };

type Section = 'community' | 'home' | 'rankings' | 'profile' | 'follows' | 'gym' | 'platform';

const EXERCISES = ['Press de banca', 'Sentadilla', 'Peso muerto', 'Dominadas'];
const EXERCISE_CATEGORIES = ['Hasta 64 kg', '65–74 kg', '75–89 kg', '90–104 kg', '105 kg o más'];

function initials(name = 'GYM SOCIAL') {
  return name.split(' ').filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}
function niceDate(value: string) {
  return new Date(value).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
}
function dateKeyInZone(value: Date | string, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(value));
}
function dateKeyToUtcDay(key: string) {
  const [year, month, day] = key.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / 86400000;
}
function calculateStreak(sessions: SessionRow[], timeZone = 'America/Mexico_City') {
  const dates = [...new Set(
    sessions.filter((session) => session.valid_session && session.exit_at)
      .map((session) => dateKeyInZone(session.entry_at, timeZone)),
  )].sort();
  if (!dates.length) return 0;
  const todayKey = dateKeyInZone(new Date(), timeZone);
  const gap = dateKeyToUtcDay(todayKey) - dateKeyToUtcDay(dates[dates.length - 1]);
  if (gap > 2 || gap < 0) return 0;
  let count = 1;
  for (let i = dates.length - 1; i > 0; i -= 1) {
    const dayGap = dateKeyToUtcDay(dates[i]) - dateKeyToUtcDay(dates[i - 1]);
    if (dayGap <= 2) count += dayGap;
    else break;
  }
  return count + gap;
}
function monthStartInZone(timeZone = 'America/Mexico_City') {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === 'year')?.value ?? '2026';
  const month = parts.find((part) => part.type === 'month')?.value ?? '01';
  return `${year}-${month}-01`;
}

function createUuid() {
  const webCrypto = globalThis.crypto;

  if (!webCrypto || typeof webCrypto.getRandomValues !== 'function') {
    throw new Error('Este navegador no permite generar identificadores seguros.');
  }

  const bytes = new Uint8Array(16);
  webCrypto.getRandomValues(bytes);

  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(
    bytes,
    (byte) => byte.toString(16).padStart(2, '0')
  ).join('');

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
export default function HomePage() {
  const configured = Boolean(supabaseClient);
  const db = supabaseClient;
  const [user, setUser] = useState<User | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileEditing, setProfileEditing] = useState(false);
  const [publicFollowerCount, setPublicFollowerCount] = useState(0);
  const [publicFollowers, setPublicFollowers] = useState<ProfileFollower[]>([]);
  const [ownLifts, setOwnLifts] = useState<Array<{ id: string; exercise: string; category: string; weight_kg: number; submitted_at: string }>>([]);
  const [joinedChallengeIds, setJoinedChallengeIds] = useState<string[]>([]);
  const [viewedProfile, setViewedProfile] = useState<Profile | null>(null);
  const [memberProfilePosts, setMemberProfilePosts] = useState<FeedPost[]>([]);
  const [memberProfileChallenges, setMemberProfileChallenges] = useState<Challenge[]>([]);
  const [memberProfileLifts, setMemberProfileLifts] = useState<Array<{ id: string; exercise: string; category: string; weight_kg: number; submitted_at: string }>>([]);
  const [outgoingFollow, setOutgoingFollow] = useState<FollowRequest | null>(null);
  const [incomingFollow, setIncomingFollow] = useState<FollowRequest | null>(null);
  const [incomingFollowRequests, setIncomingFollowRequests] = useState<FollowInboxItem[]>([]);
  const [loadingFollowRequests, setLoadingFollowRequests] = useState(false);
  const [profileActionBusy, setProfileActionBusy] = useState(false);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [gymId, setGymId] = useState('');
  const [section, setSection] = useState<Section>('community');
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [rankings, setRankings] = useState<Ranking[]>([]);
  const [exercise, setExercise] = useState(EXERCISES[0]);
  const [category, setCategory] = useState(EXERCISE_CATEGORIES[2]);
  const [liftExercise, setLiftExercise] = useState(EXERCISES[0]);
  const [liftCategory, setLiftCategory] = useState(EXERCISE_CATEGORIES[2]);
  const [liftWeight, setLiftWeight] = useState('');
  const [liftBodyweight, setLiftBodyweight] = useState('');
  const [liftFile, setLiftFile] = useState<File | null>(null);
  const [submittingLift, setSubmittingLift] = useState(false);
  const [lifts, setLifts] = useState<LiftRow[]>([]);
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [postText, setPostText] = useState('');
  const [postFile, setPostFile] = useState<File | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [gymName, setGymName] = useState('');
  const [gymAddress, setGymAddress] = useState('');
  const [gymPhone, setGymPhone] = useState('');
  const [gymContactName, setGymContactName] = useState('');
  const [gymWebsite, setGymWebsite] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [gymInviteCodes, setGymInviteCodes] = useState<Record<string, string>>({});
  const [showAddGymForm, setShowAddGymForm] = useState(false);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [ownGymRequest, setOwnGymRequest] = useState<OwnGymRequest | null>(null);
  const [platformRequests, setPlatformRequests] = useState<PlatformGymRequest[]>([]);
  const [reviewingRequestId, setReviewingRequestId] = useState('');
  const [accessSecret, setAccessSecret] = useState('');
  const [generatingAccessSecret, setGeneratingAccessSecret] = useState(false);
  const [gymMembers, setGymMembers] = useState<GymMemberOption[]>([]);
  const [accessMappings, setAccessMappings] = useState<AccessMapping[]>([]);
  const [mappingUserId, setMappingUserId] = useState('');
  const [externalMemberRef, setExternalMemberRef] = useState('');
  const [savingAccessMapping, setSavingAccessMapping] = useState(false);
  const [bio, setBio] = useState('');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [instagram, setInstagram] = useState('');
  const [tiktok, setTiktok] = useState('');
  const [visibility, setVisibility] = useState('members');
  const [screenOptIn, setScreenOptIn] = useState(false);
  const [activities, setActivities] = useState<string[]>([]);
  const [showChallenges, setShowChallenges] = useState(true);
  const [showRankings, setShowRankings] = useState(true);
  const [screenDevices, setScreenDevices] = useState<ScreenDevice[]>([]);
const [screenDeviceName, setScreenDeviceName] = useState('Pantalla principal');
const [screenPairingCode, setScreenPairingCode] = useState('');
const [screenPairingExpires, setScreenPairingExpires] = useState('');
const [loadingScreenDevices, setLoadingScreenDevices] = useState(false);
const [generatingScreenCode, setGeneratingScreenCode] = useState(false);
const [revokingScreenDevice, setRevokingScreenDevice] = useState('');
const [testAttendanceUserId, setTestAttendanceUserId] = useState('');
const [testingAttendance, setTestingAttendance] = useState(false);
  const [challengeTitle, setChallengeTitle] = useState('');
  const [challengeDescription, setChallengeDescription] = useState('');
  const [challengeStart, setChallengeStart] = useState(INITIAL_CHALLENGE_START);
  const [challengeEnd, setChallengeEnd] = useState(INITIAL_CHALLENGE_END);

  const activeMembership = memberships.find((item) => item.gym_id === gymId) ?? memberships[0];
  const activeGym = activeMembership?.gym;
  const isStaff = ['owner', 'admin', 'staff'].includes(activeMembership?.role ?? '');
  const isAdmin = ['owner', 'admin'].includes(activeMembership?.role ?? '');

  const showError = (value: string) => { setError(value); setMessage(''); };
  const showMessage = (value: string) => { setMessage(value); setError(''); };

  const loadWorkspace = useCallback(async (client: SupabaseClient, currentUser: User) => {
    const [profileResult, membershipResult, adminResult, requestResult] = await Promise.all([
      client.from('profiles').select('*').eq('id', currentUser.id).maybeSingle(),
      client.from('gym_memberships').select('gym_id,role,status,gyms(id,name,slug,timezone)').eq('user_id', currentUser.id).eq('status', 'active'),
      client.from('platform_admins')
        .select('user_id')
        .eq('user_id', currentUser.id)
        .maybeSingle(),
      client.from('gym_creation_requests').select('id,gym_name,status,created_at,review_note,gym_id')
        .eq('requester_id', currentUser.id).order('created_at', { ascending: false }).limit(1),
    ]);
    if (profileResult.error) throw profileResult.error;
    if (membershipResult.error) throw membershipResult.error;
    if (adminResult.error) throw adminResult.error;
    if (requestResult.error) throw requestResult.error;
    const platformAdmin = Boolean(adminResult.data);
    const p = profileResult.data as Profile | null;
    if (p?.avatar_path) {
      const avatar = await client.storage.from('profile-media').createSignedUrl(p.avatar_path, 3600);
      p.avatar_url = avatar.data?.signedUrl;
    }
    setProfile(p);
    if (p) {
      const [countResult, followersResult] = await Promise.all([
        client.rpc('get_public_follower_count', { p_profile_id: p.id }),
        client.rpc('get_public_followers', { p_profile_id: p.id }),
      ]);
      if (countResult.error) throw countResult.error;
      if (followersResult.error) throw followersResult.error;
      const followerRows = (followersResult.data ?? []) as Array<{ follower_id: string; full_name: string | null; username: string; avatar_path: string | null }>;
      const hydratedFollowers = await Promise.all(followerRows.map(async (row) => {
        let avatarUrl: string | null = null;
        if (row.avatar_path) {
          const signed = await client.storage.from('profile-media').createSignedUrl(row.avatar_path, 1800);
          avatarUrl = signed.data?.signedUrl ?? null;
        }
        return { id: row.follower_id, full_name: row.full_name, username: row.username, avatar_url: avatarUrl };
      }));
      setPublicFollowerCount(Number(countResult.data ?? 0));
      setPublicFollowers(hydratedFollowers);
    } else {
      setPublicFollowerCount(0);
      setPublicFollowers([]);
    }
    setBio(p?.bio ?? '');
    setInstagram(p?.social_links?.instagram ?? '');
    setTiktok(p?.social_links?.tiktok ?? '');
    setVisibility(p?.profile_visibility ?? 'members');
    setScreenOptIn(Boolean(p?.public_screen_opt_in));
    setActivities(Array.isArray(p?.activities) ? p.activities : []);
    setShowChallenges(p?.show_challenges !== false);
    setShowRankings(p?.show_rankings !== false);
    const rows: Membership[] = ((membershipResult.data ?? []) as MembershipQueryRow[])
      .map((row) => ({
        gym_id: row.gym_id, role: row.role, status: row.status,
        gym: Array.isArray(row.gyms) ? row.gyms[0] ?? null : row.gyms,
      }))
      .filter((row): row is Membership => row.gym !== null);
    setMemberships(rows);
    const inviteCodeEntries = await Promise.all(rows
      .filter((row) => row.role === 'owner' || row.role === 'admin')
      .map(async (row) => {
        const { data: code, error: codeError } = await client.rpc('get_gym_invite_code', {
          p_gym_id: row.gym_id,
        });
        if (codeError) throw codeError;
        return [row.gym_id, typeof code === 'string' ? code : ''] as const;
      }));
    setGymInviteCodes(Object.fromEntries(inviteCodeEntries));
    setIsPlatformAdmin(platformAdmin);
    setOwnGymRequest((requestResult.data?.[0] ?? null) as OwnGymRequest | null);
    setGymId((currentGymId) => rows.some((row) => row.gym_id === currentGymId) ? currentGymId : (rows[0]?.gym_id ?? ''));
    if (platformAdmin) {
      const pendingResult = await client.rpc('list_pending_gym_requests');
      if (pendingResult.error) throw pendingResult.error;
      setPlatformRequests((pendingResult.data ?? []) as PlatformGymRequest[]);
      if (rows.length === 0) setSection('platform');
    } else {
      setPlatformRequests([]);
      setSection('community');
    }
  }, []);

  const loadGymData = useCallback(async (client: SupabaseClient, currentGymId: string, currentUserId: string, isCurrent: IsCurrentRequest = () => true) => {
    if (!currentGymId) return;
    const [postResult, sessionResult, challengeResult, ownLiftsResult, joinedChallengesResult] = await Promise.all([
      client.from('posts')
        .select('id,author_id,body,media_path,media_type,created_at,profiles!posts_author_id_fkey(full_name,username,avatar_path)')
        .eq('gym_id', currentGymId).order('created_at', { ascending: false }).limit(30),
      client.from('attendance_sessions').select('id,entry_at,exit_at,duration_minutes,valid_session,session_status')
        .eq('gym_id', currentGymId).eq('user_id', currentUserId).neq('session_status', 'cancelled').order('entry_at', { ascending: false }).limit(90),
      client.from('challenges').select('id,title,description,starts_at,ends_at,status,reward')
        .eq('gym_id', currentGymId).in('status', ['active','draft']).order('starts_at', { ascending: true }),
      client.from('lift_submissions').select('id,exercise,category,weight_kg,submitted_at')
        .eq('gym_id', currentGymId).eq('user_id', currentUserId).eq('status', 'approved')
        .order('submitted_at', { ascending: false }).limit(30),
      client.from('challenge_participants').select('challenge_id').eq('user_id', currentUserId),
    ]);
    if (postResult.error) throw postResult.error;
    if (sessionResult.error) throw sessionResult.error;
    if (challengeResult.error) throw challengeResult.error;
    if (ownLiftsResult.error) throw ownLiftsResult.error;
    if (joinedChallengesResult.error) throw joinedChallengesResult.error;
    if (!isCurrent()) return;

    const rawPosts = (postResult.data ?? []) as PostQueryRow[];
    const ids = rawPosts.map((post) => post.id);
    const [likesResult, ownLikesResult] = ids.length ? await Promise.all([
      client.from('post_likes').select('post_id,user_id').in('post_id', ids),
      client.from('post_likes').select('post_id').eq('user_id', currentUserId).in('post_id', ids),
    ]) : [{ data: [], error: null }, { data: [], error: null }];
    if (likesResult.error) throw likesResult.error;
    if (ownLikesResult.error) throw ownLikesResult.error;
    if (!isCurrent()) return;
    const ownLiked = new Set(((ownLikesResult.data ?? []) as LikeQueryRow[]).map((row) => row.post_id));
    const likeCounts = new Map<string, number>();
    ((likesResult.data ?? []) as LikeQueryRow[]).forEach((row) => likeCounts.set(row.post_id, (likeCounts.get(row.post_id) ?? 0) + 1));

    const hydrated: FeedPost[] = await Promise.all(rawPosts.map(async (post) => {
      let mediaUrl: string | undefined;
      if (post.media_path) {
        const signed = await client.storage.from('gym-media').createSignedUrl(post.media_path, 3600);
        mediaUrl = signed.data?.signedUrl;
      }
      const author = Array.isArray(post.profiles) ? post.profiles[0] : post.profiles;
      if (author?.avatar_path) {
        const avatar = await client.storage.from('profile-media').createSignedUrl(author.avatar_path, 3600);
        author.avatar_url = avatar.data?.signedUrl;
      }
      return {
        ...post,
        author,
        media_url: mediaUrl,
        likes: likeCounts.get(post.id) ?? 0,
        liked: ownLiked.has(post.id),
      };
    }));
    if (!isCurrent()) return;
    setPosts(hydrated);
    setSessions(sessionResult.data ?? []);
    setChallenges(challengeResult.data ?? []);
    setOwnLifts((ownLiftsResult.data ?? []) as Array<{ id: string; exercise: string; category: string; weight_kg: number; submitted_at: string }>);
    setJoinedChallengeIds(((joinedChallengesResult.data ?? []) as Array<{ challenge_id: string }>).map((row) => row.challenge_id));
  }, []);

  const loadIncomingFollowRequests = useCallback(async (client: SupabaseClient, currentGymId: string, currentUserId: string, isCurrent: IsCurrentRequest = () => true) => {
    if (!currentGymId) { setIncomingFollowRequests([]); return; }
    setLoadingFollowRequests(true);
    try {
      const { data, error: requestsError } = await client.from('follow_requests')
        .select('gym_id,follower_id,followed_id,status,created_at')
        .eq('gym_id', currentGymId).eq('followed_id', currentUserId).eq('status', 'pending')
        .order('created_at', { ascending: false });
      if (requestsError) throw requestsError;
      const rows = (data ?? []) as Array<{ gym_id: string; follower_id: string; followed_id: string; status: 'pending'; created_at: string }>;
      const ids = [...new Set(rows.map((row) => row.follower_id))];
      const profilesResult = ids.length
        ? await client.from('profiles').select('id,full_name,username,bio,profile_visibility,avatar_path,social_links,public_screen_opt_in,activities,show_challenges,show_rankings').in('id', ids)
        : { data: [], error: null };
      if (profilesResult.error) throw profilesResult.error;
      if (!isCurrent()) return;
      const profiles = new Map(((profilesResult.data ?? []) as Profile[]).map((item) => [item.id, item]));
      const hydratedRequests = await Promise.all(rows.map(async (row) => {
        const item = profiles.get(row.follower_id);
        if (!item) return null;
        let avatarUrl: string | undefined;
        if (item.avatar_path) {
          const signed = await client.storage.from('profile-media').createSignedUrl(item.avatar_path, 3600);
          avatarUrl = signed.data?.signedUrl;
        }
        return { ...row, profile: { ...item, avatar_url: avatarUrl } } as FollowInboxItem;
      }));
      const inbox = hydratedRequests.filter((item): item is FollowInboxItem => item !== null);
      if (isCurrent()) setIncomingFollowRequests(inbox);
    } finally {
      if (isCurrent()) setLoadingFollowRequests(false);
    }
  }, []);

  const loadRankings = useCallback(async (client: SupabaseClient, currentGymId: string, gymTimezone = 'America/Mexico_City', isCurrent: IsCurrentRequest = () => true) => {
    if (!currentGymId) return;
    const monthStart = monthStartInZone(gymTimezone);
    const { data, error: queryError } = await client.from('monthly_rankings')
      .select('lift_id,user_id,exercise,category,best_weight_kg,video_path')
      .eq('gym_id', currentGymId).eq('ranking_month', monthStart)
      .eq('exercise', exercise).eq('category', category)
      .order('best_weight_kg', { ascending: false }).limit(30);
    if (queryError) throw queryError;
    if (!isCurrent()) return;
    const userIds = [...new Set(((data ?? []) as RankingQueryRow[]).map((row) => row.user_id))];
    const profilesResult = userIds.length ? await client.from('profiles').select('id,full_name,username').in('id', userIds) : { data: [], error: null };
    if (profilesResult.error) throw profilesResult.error;
    if (!isCurrent()) return;
    const profilesById = new Map(((profilesResult.data ?? []) as ProfileQueryRow[]).map((profile) => [profile.id, profile]));
    const rankedRows: Ranking[] = await Promise.all(((data ?? []) as RankingQueryRow[]).map(async (row, index) => {
      const signed = index === 0 && row.video_path ? await client.storage.from('lift-media').createSignedUrl(row.video_path, 3600) : null;
      return { ...row, profile: profilesById.get(row.user_id), video_url: signed?.data?.signedUrl };
    }));
    if (!isCurrent()) return;
    setRankings(rankedRows);
  }, [exercise, category]);

  const loadAdminData = useCallback(async (client: SupabaseClient, currentGymId: string, isCurrent: IsCurrentRequest = () => true) => {
    const [liftResult] = await Promise.all([
      client.from('lift_submissions')
        .select('id,exercise,category,weight_kg,video_path,user_id,submitted_at,profiles!lift_submissions_user_id_fkey(full_name)')
        .eq('gym_id', currentGymId).eq('status', 'pending').order('submitted_at', { ascending: true }),
    ]);
    if (liftResult.error) throw liftResult.error;
    if (!isCurrent()) return;
    const pending: LiftRow[] = await Promise.all(((liftResult.data ?? []) as LiftQueryRow[]).map(async (row) => {
      const signed = await client.storage.from('lift-media').createSignedUrl(row.video_path, 3600);
      return { ...row, video_url: signed.data?.signedUrl, profile: Array.isArray(row.profiles) ? row.profiles[0] : row.profiles };
    }));
    if (!isCurrent()) return;
    setLifts(pending);
  }, []);

  const loadAccessMappings = useCallback(async (client: SupabaseClient, currentGymId: string, isCurrent: IsCurrentRequest = () => true) => {
    const [membersResult, mappingsResult] = await Promise.all([
      client.from('gym_memberships').select('user_id').eq('gym_id', currentGymId).eq('status', 'active'),
      client.from('gym_access_credentials').select('id,user_id,external_member_ref,status').eq('gym_id', currentGymId).order('created_at', { ascending: false }),
    ]);
    if (membersResult.error) throw membersResult.error;
    if (mappingsResult.error) throw mappingsResult.error;
    if (!isCurrent()) return;
    const ids = [...new Set([
      ...((membersResult.data ?? []) as UserIdQueryRow[]).map((row) => row.user_id),
      ...((mappingsResult.data ?? []) as UserIdQueryRow[]).map((row) => row.user_id),
    ])];
    const profilesResult = ids.length
      ? await client.from('profiles').select('id,full_name,username').in('id', ids)
      : { data: [], error: null };
    if (profilesResult.error) throw profilesResult.error;
    if (!isCurrent()) return;
    const byId = new Map<string, { full_name: string; username: string }>(((profilesResult.data ?? []) as ProfileQueryRow[]).map((row) => [row.id, row] as const));
    setGymMembers(((membersResult.data ?? []) as UserIdQueryRow[]).map((row) => ({
      user_id: row.user_id,
      full_name: byId.get(row.user_id)?.full_name ?? 'Socio',
      username: byId.get(row.user_id)?.username ?? '',
    })));
    setAccessMappings(((mappingsResult.data ?? []) as AccessMappingQueryRow[]).map((row) => ({
      ...row,
      full_name: byId.get(row.user_id)?.full_name ?? 'Socio',
      username: byId.get(row.user_id)?.username ?? '',
    })));
  }, []);

  useEffect(() => {
    if (!configured) return;
    const client = db;
    if (!client) return;
    let alive = true;
    const init = async () => {
      const { data, error: sessionError } = await client.auth.getSession();
      if (!alive) return;
      if (sessionError) showError(sessionError.message);
      const current = data.session?.user ?? null;
      setUser(current);
      if (current) {
        try { await loadWorkspace(client, current); }
        catch (err: unknown) { showError(getErrorMessage(err, 'No se pudo cargar tu cuenta.')); }
      }
    };
    void init();
    const { data: listener } = client.auth.onAuthStateChange((_event: AuthChangeEvent, session: Session | null) => {
      const current = session?.user ?? null;
      setUser(current);
      if (current) {
        window.setTimeout(() => {
          if (alive) void loadWorkspace(client, current).catch((err: unknown) => showError(getErrorMessage(err, 'No se pudo cargar tu cuenta.')));
        }, 0);
      } else {
        setProfile(null); setMemberships([]); setGymId(''); setPosts([]);
        setIsPlatformAdmin(false); setOwnGymRequest(null); setPlatformRequests([]); setSection('community');
      }
    });
    return () => { alive = false; listener.subscription.unsubscribe(); };
  }, [configured, db, loadWorkspace]);

  useEffect(() => {
    if (!db || !user || !gymId) return;

    let active = true;
    const isCurrent = () => active;
    const timer = window.setTimeout(() => {
      if (!isCurrent()) return;

      const tasks: Promise<void>[] = [
        loadGymData(db, gymId, user.id, isCurrent),
        loadRankings(db, gymId, activeGym?.timezone, isCurrent),
        loadIncomingFollowRequests(db, gymId, user.id, isCurrent),
      ];
      if (isStaff) tasks.push(loadAdminData(db, gymId, isCurrent));
      if (isAdmin) tasks.push(loadAccessMappings(db, gymId, isCurrent));

      void Promise.all(tasks).catch((err: unknown) => {
        if (isCurrent()) showError(getErrorMessage(err, 'No se pudieron cargar los datos del gimnasio.'));
      });
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [db, user, gymId, isStaff, isAdmin, activeGym?.timezone, loadGymData, loadRankings, loadAdminData, loadAccessMappings, loadIncomingFollowRequests]);

  const handleAuth = async (event: FormEvent) => {
    event.preventDefault(); if (!db) return;
    setBusy(true); setError(''); setMessage('');
    try {
      if (authMode === 'signup') {
        const username = (email.split('@')[0] || 'socio').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24);
        const { data, error: authError } = await db.auth.signUp({
          email, password,
          options: { data: { full_name: fullName.trim(), username } },
        });
        if (authError) throw authError;
        if (!data.session) showMessage('Cuenta creada. Revisa tu correo para confirmar el registro y después inicia sesión.');
      } else {
        const { error: authError } = await db.auth.signInWithPassword({ email, password });
        if (authError) throw authError;
      }
    } catch (err: unknown) { showError(getErrorMessage(err, 'No se pudo completar el acceso.')); }
    finally { setBusy(false); }
  };

  const submitGymRequest = async (event: FormEvent) => {
    event.preventDefault(); if (!db) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const { error: rpcError } = await db.rpc('submit_gym_request', {
        p_name: gymName.trim(),
        p_address: gymAddress.trim(),
        p_phone: gymPhone.trim(),
        p_responsible_name: gymContactName.trim(),
        p_website_or_social: gymWebsite.trim() || null,
      });
      if (rpcError) throw rpcError;
      setGymName(''); setGymAddress(''); setGymPhone(''); setGymContactName(''); setGymWebsite('');
      const { data } = await db.auth.getUser();
      if (data.user) await loadWorkspace(db, data.user);
      showMessage('Solicitud enviada. El gimnasio quedará disponible cuando el administrador general la apruebe.');
    } catch (err: unknown) { showError(getErrorMessage(err, 'No se pudo enviar la solicitud.')); }
    finally { setBusy(false); }
  };

  const reviewGymRequest = async (requestId: string, decision: 'approved' | 'rejected') => {
    if (!db || !user || !isPlatformAdmin) return;
    setReviewingRequestId(requestId); setError(''); setMessage('');
    try {
      const { error: rpcError } = await db.rpc('review_gym_request', {
        p_request_id: requestId,
        p_decision: decision,
        p_review_note: null,
      });
      if (rpcError) throw rpcError;
      await loadWorkspace(db, user);
      showMessage(decision === 'approved' ? 'Gimnasio aprobado. El solicitante ya tiene una membresía de propietario.' : 'Solicitud rechazada.');
    } catch (err: unknown) {
      showError(getErrorMessage(err, 'No se pudo revisar la solicitud.'));
    } finally {
      setReviewingRequestId('');
    }
  };

  const joinGym = async (event: FormEvent) => {
    event.preventDefault(); if (!db) return;
    setBusy(true);
    try {
      const { data: joinedGymId, error: rpcError } = await db.rpc('join_gym_by_code', { p_invite_code: inviteCode.trim().toUpperCase() });
      if (rpcError) throw rpcError;
      if (!joinedGymId) throw new Error('El código no es válido. Revisa el código o espera antes de volver a intentarlo.');
      setInviteCode('');
      const { data } = await db.auth.getUser();
      if (data.user) await loadWorkspace(db, data.user);
      if (joinedGymId) setGymId(String(joinedGymId));
      setShowAddGymForm(false);
      showMessage('Te has unido al gimnasio.');
    } catch (err: unknown) { showError(getErrorMessage(err, 'No se pudo unir al gimnasio.')); }
    finally { setBusy(false); }
  };


  const openMemberProfile = async (profileId: string) => {
    if (!db || !user || !gymId) return;
    if (profileId === user.id) {
      setSection('profile');
      setViewedProfile(null);
      setMemberProfilePosts([]); setMemberProfileChallenges([]); setMemberProfileLifts([]);
      return;
    }
    setProfileActionBusy(true);
    setError('');
    try {
      const { data: memberProfile, error: profileError } = await db
        .from('profiles')
        .select('id,full_name,username,bio,profile_visibility,avatar_path,social_links,public_screen_opt_in,activities,show_challenges,show_rankings')
        .eq('id', profileId)
        .maybeSingle();
      if (profileError) throw profileError;
      if (!memberProfile) throw new Error('Este perfil no está disponible o su configuración de privacidad no permite verlo.');
      if (memberProfile.avatar_path) {
        const avatar = await db.storage.from('profile-media').createSignedUrl(memberProfile.avatar_path, 3600);
        memberProfile.avatar_url = avatar.data?.signedUrl;
      }

      const [outgoingResult, incomingResult, memberPostsResult] = await Promise.all([
        db.from('follow_requests').select('gym_id,follower_id,followed_id,status')
          .eq('gym_id', gymId).eq('follower_id', user.id).eq('followed_id', profileId).maybeSingle(),
        db.from('follow_requests').select('gym_id,follower_id,followed_id,status')
          .eq('gym_id', gymId).eq('follower_id', profileId).eq('followed_id', user.id).maybeSingle(),
        db.from('posts')
          .select('id,author_id,body,media_path,media_type,created_at,profiles!posts_author_id_fkey(full_name,username,avatar_path)')
          .eq('gym_id', gymId).eq('author_id', profileId).order('created_at', { ascending: false }).limit(30),
      ]);
      if (outgoingResult.error) throw outgoingResult.error;
      if (incomingResult.error) throw incomingResult.error;
      if (memberPostsResult.error) throw memberPostsResult.error;

      const rawMemberPosts = (memberPostsResult.data ?? []) as PostQueryRow[];
      const postIds = rawMemberPosts.map((post) => post.id);
      const [memberLikesResult, memberOwnLikesResult] = postIds.length ? await Promise.all([
        db.from('post_likes').select('post_id,user_id').in('post_id', postIds),
        db.from('post_likes').select('post_id').eq('user_id', user.id).in('post_id', postIds),
      ]) : [{ data: [], error: null }, { data: [], error: null }];
      if (memberLikesResult.error) throw memberLikesResult.error;
      if (memberOwnLikesResult.error) throw memberOwnLikesResult.error;
      const memberLikeCounts = new Map<string, number>();
      ((memberLikesResult.data ?? []) as LikeQueryRow[]).forEach((row) => memberLikeCounts.set(row.post_id, (memberLikeCounts.get(row.post_id) ?? 0) + 1));
      const memberOwnLiked = new Set(((memberOwnLikesResult.data ?? []) as LikeQueryRow[]).map((row) => row.post_id));
      const memberPosts: FeedPost[] = await Promise.all(rawMemberPosts.map(async (post) => {
        const media = post.media_path ? await db.storage.from('gym-media').createSignedUrl(post.media_path, 3600) : null;
        const author = Array.isArray(post.profiles) ? post.profiles[0] : post.profiles;
        if (author?.avatar_path) {
          const signedAvatar = await db.storage.from('profile-media').createSignedUrl(author.avatar_path, 3600);
          author.avatar_url = signedAvatar.data?.signedUrl;
        }
        return { ...post, author, media_url: media?.data?.signedUrl, likes: memberLikeCounts.get(post.id) ?? 0, liked: memberOwnLiked.has(post.id) };
      }));

      let memberChallenges: Challenge[] = [];
      if (memberProfile.show_challenges !== false) {
        const { data: participantRows, error: participantError } = await db.from('challenge_participants')
          .select('challenge_id').eq('user_id', profileId);
        if (participantError) throw participantError;
        const challengeIds = [...new Set(((participantRows ?? []) as Array<{ challenge_id: string }>).map((row) => row.challenge_id))];
        if (challengeIds.length) {
          const { data: challengeRows, error: challengeError } = await db.from('challenges')
            .select('id,title,description,starts_at,ends_at,status,reward').eq('gym_id', gymId).eq('status', 'active').in('id', challengeIds)
            .order('starts_at', { ascending: false });
          if (challengeError) throw challengeError;
          memberChallenges = (challengeRows ?? []) as Challenge[];
        }
      }

      let memberLifts: Array<{ id: string; exercise: string; category: string; weight_kg: number; submitted_at: string }> = [];
      if (memberProfile.show_rankings !== false) {
        const { data: liftRows, error: liftError } = await db.from('lift_submissions')
          .select('id,exercise,category,weight_kg,submitted_at').eq('gym_id', gymId).eq('user_id', profileId)
          .eq('status', 'approved').order('submitted_at', { ascending: false }).limit(30);
        if (liftError) throw liftError;
        memberLifts = (liftRows ?? []) as typeof memberLifts;
      }

      setProfileEditing(false);
      setViewedProfile({ ...memberProfile, activities: Array.isArray(memberProfile.activities) ? memberProfile.activities : [], show_challenges: memberProfile.show_challenges !== false, show_rankings: memberProfile.show_rankings !== false, avatar_url: memberProfile.avatar_url } as Profile);
      setMemberProfilePosts(memberPosts);
      setMemberProfileChallenges(memberChallenges);
      setMemberProfileLifts(memberLifts);
      setOutgoingFollow(outgoingResult.data as FollowRequest | null);
      setIncomingFollow(incomingResult.data as FollowRequest | null);
      setSection('community');
    } catch (err: unknown) {
      showError(getErrorMessage(err, 'No se pudo abrir el perfil.'));
    } finally {
      setProfileActionBusy(false);
    }
  };

  const sendFollowRequest = async () => {
    if (!db || !user || !viewedProfile || !gymId || profileActionBusy) return;
    setProfileActionBusy(true);
    try {
      if (outgoingFollow && (outgoingFollow.status === 'accepted' || outgoingFollow.status === 'pending' || outgoingFollow.status === 'rejected')) {
        const { error: deleteError } = await db.from('follow_requests').delete().eq('gym_id', outgoingFollow.gym_id).eq('follower_id', outgoingFollow.follower_id).eq('followed_id', outgoingFollow.followed_id);
        if (deleteError) throw deleteError;
        setOutgoingFollow(null);
        if (outgoingFollow.status === 'rejected') {
          const { data, error: insertError } = await db.from('follow_requests')
            .insert({ gym_id: gymId, follower_id: user.id, followed_id: viewedProfile.id, status: 'pending' })
            .select('gym_id,follower_id,followed_id,status').single();
          if (insertError) throw insertError;
          setOutgoingFollow(data as FollowRequest);
        }
      } else if (!outgoingFollow) {
        const { data, error: insertError } = await db.from('follow_requests')
          .insert({ gym_id: gymId, follower_id: user.id, followed_id: viewedProfile.id, status: 'pending' })
          .select('gym_id,follower_id,followed_id,status').single();
        if (insertError) throw insertError;
        setOutgoingFollow(data as FollowRequest);
      }
      showMessage('Solicitud de seguimiento actualizada.');
    } catch (err: unknown) {
      showError(getErrorMessage(err, 'No se pudo actualizar el seguimiento.'));
    } finally {
      setProfileActionBusy(false);
    }
  };

  const respondToFollowRequest = async (decision: 'accepted' | 'rejected') => {
    if (!db || !incomingFollow || profileActionBusy) return;
    setProfileActionBusy(true);
    try {
      const { error: updateError } = await db.from('follow_requests')
        .update({ status: decision }).eq('gym_id', incomingFollow.gym_id).eq('follower_id', incomingFollow.follower_id).eq('followed_id', incomingFollow.followed_id);
      if (updateError) throw updateError;
      setIncomingFollow({ ...incomingFollow, status: decision });
      await loadIncomingFollowRequests(db, gymId, user?.id ?? '');
      showMessage(decision === 'accepted' ? 'Solicitud aceptada.' : 'Solicitud rechazada.');
    } catch (err: unknown) {
      showError(getErrorMessage(err, 'No se pudo responder a la solicitud.'));
    } finally {
      setProfileActionBusy(false);
    }
  };

  const respondToInboxRequest = async (request: FollowInboxItem, decision: 'accepted' | 'rejected') => {
    if (!db || !user || profileActionBusy) return;
    setProfileActionBusy(true);
    try {
      const { error: updateError } = await db.from('follow_requests').update({ status: decision })
        .eq('gym_id', request.gym_id).eq('follower_id', request.follower_id)
        .eq('followed_id', user.id).eq('status', 'pending');
      if (updateError) throw updateError;
      setIncomingFollowRequests((current) => current.filter((item) => !(item.gym_id === request.gym_id && item.follower_id === request.follower_id)));
      showMessage(decision === 'accepted' ? 'Solicitud aceptada.' : 'Solicitud rechazada.');
    } catch (err: unknown) {
      showError(getErrorMessage(err, 'No se pudo responder a la solicitud.'));
    } finally {
      setProfileActionBusy(false);
    }
  };

  const closeMemberProfile = () => {
    setViewedProfile(null);
    setOutgoingFollow(null);
    setIncomingFollow(null);
    setMemberProfilePosts([]);
    setMemberProfileChallenges([]);
    setMemberProfileLifts([]);
    setSection('community');
  };

  const publishPost = async (event: FormEvent) => {
    event.preventDefault(); if (!db || !user || !gymId) return;
    if (!postText.trim() && !postFile) { showError('Agrega una descripción o un archivo.'); return; }
    if (postFile && postFile.size > 100 * 1024 * 1024) { showError('El archivo supera el límite de 100 MB.'); return; }
    setPublishing(true); setError('');
    try {
      let mediaPath: string | null = null;
      let mediaType: string | null = null;
      if (postFile) {
        const extension = postFile.name.split('.').pop()?.toLowerCase() || 'bin';
        mediaPath = `${gymId}/${user.id}/${createUuid()}.${extension}`;
        const uploaded = await db.storage.from('gym-media').upload(mediaPath, postFile, { contentType: postFile.type, upsert: false });
        if (uploaded.error) throw uploaded.error;
        mediaType = postFile.type.startsWith('video/') ? 'video' : 'image';
      }
      const { error: insertError } = await db.from('posts').insert({
        gym_id: gymId, author_id: user.id, body: postText.trim(), media_path: mediaPath, media_type: mediaType,
      });
      if (insertError) {
        if (mediaPath) await db.storage.from('gym-media').remove([mediaPath]);
        throw insertError;
      }
      setPostText(''); setPostFile(null);
      const fileInput = document.getElementById('post-file') as HTMLInputElement | null;
      if (fileInput) fileInput.value = '';
      await loadGymData(db, gymId, user.id);
      showMessage('Publicación compartida con tu gimnasio.');
    } catch (err: unknown) { showError(getErrorMessage(err, 'No se pudo publicar.')); }
    finally { setPublishing(false); }
  };

  const submitLift = async (event: FormEvent) => {
    event.preventDefault();
    if (!db || !user || !gymId) return;
    if (!liftFile || !liftFile.type.startsWith('video/')) { showError('Adjunta un video del levantamiento.'); return; }
    if (!liftWeight || Number(liftWeight) <= 0) { showError('Escribe el peso levantado.'); return; }
    if (liftFile.size > 100 * 1024 * 1024) { showError('El video supera el límite de 100 MB.'); return; }
    setSubmittingLift(true);
    try {
      const extension = liftFile.name.split('.').pop()?.toLowerCase() || 'mp4';
      const videoPath = `${gymId}/${user.id}/${createUuid()}.${extension}`;
      const uploaded = await db.storage.from('lift-media').upload(videoPath, liftFile, { contentType: liftFile.type, upsert: false });
      if (uploaded.error) throw uploaded.error;
      const { error: insertError } = await db.from('lift_submissions').insert({
        gym_id: gymId, user_id: user.id, exercise: liftExercise, category: liftCategory,
        weight_kg: Number(liftWeight), bodyweight_kg: liftBodyweight ? Number(liftBodyweight) : null,
        video_path: videoPath, status: 'pending',
      });
      if (insertError) {
        await db.storage.from('lift-media').remove([videoPath]);
        throw insertError;
      }
      setLiftWeight(''); setLiftBodyweight(''); setLiftFile(null);
      const input = document.getElementById('lift-video') as HTMLInputElement | null;
      if (input) input.value = '';
      showMessage('Levantamiento enviado. Aparecerá en el ranking cuando el gimnasio verifique el peso y la técnica.');
      if (isStaff) await loadAdminData(db, gymId);
    } catch (err: unknown) { showError(getErrorMessage(err, 'No se pudo enviar la marca.')); }
    finally { setSubmittingLift(false); }
  };

  const toggleLike = async (post: FeedPost) => {
    if (!db || !user) return;
    const previous = posts;
    setPosts((rows) => rows.map((row) => row.id === post.id ? { ...row, liked: !row.liked, likes: Math.max(0, row.likes + (row.liked ? -1 : 1)) } : row));
    const result = post.liked
      ? await db.from('post_likes').delete().eq('post_id', post.id).eq('user_id', user.id)
      : await db.from('post_likes').insert({ post_id: post.id, user_id: user.id });
    if (result.error) { setPosts(previous); showError(result.error.message); }
  };

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault(); if (!db || !user) return;
    setBusy(true);
    try {
      let avatarPath = profile?.avatar_path ?? null;
      if (avatarFile) {
        if (!avatarFile.type.startsWith('image/')) throw new Error('La foto de perfil debe ser una imagen.');
        if (avatarFile.size > 8 * 1024 * 1024) throw new Error('La foto de perfil no puede superar 8 MB.');
        const extension = avatarFile.name.split('.').pop()?.toLowerCase() || 'jpg';
        const newPath = `${user.id}/avatar-${createUuid()}.${extension}`;
        const uploaded = await db.storage.from('profile-media').upload(newPath, avatarFile, { contentType: avatarFile.type, upsert: false });
        if (uploaded.error) throw uploaded.error;
        avatarPath = newPath;
      }
      const { error: updateError } = await db.from('profiles').update({
        bio: bio.trim(), profile_visibility: visibility, public_screen_opt_in: screenOptIn,
        show_challenges: showChallenges, show_rankings: showRankings,
        social_links: { instagram: instagram.trim(), tiktok: tiktok.trim() }, avatar_path: avatarPath,
        activities,
      }).eq('id', user.id);
      if (updateError) throw updateError;
      const { data, error: profileError } = await db.from('profiles').select('*').eq('id', user.id).single();
      if (profileError) throw profileError;
      if (data.avatar_path) {
        const avatar = await db.storage.from('profile-media').createSignedUrl(data.avatar_path, 3600);
        data.avatar_url = avatar.data?.signedUrl;
      }
      if (profile?.avatar_path && avatarPath && profile.avatar_path !== avatarPath) {
        await db.storage.from('profile-media').remove([profile.avatar_path]);
      }
      setProfile(data); setAvatarFile(null); setProfileEditing(false);
      const [countResult, followersResult] = await Promise.all([
        db.rpc('get_public_follower_count', { p_profile_id: user.id }),
        db.rpc('get_public_followers', { p_profile_id: user.id }),
      ]);
      if (countResult.error) throw countResult.error;
      if (followersResult.error) throw followersResult.error;
      const followerRows = (followersResult.data ?? []) as Array<{ follower_id: string; full_name: string | null; username: string; avatar_path: string | null }>;
      const refreshedFollowers = await Promise.all(followerRows.map(async (row) => {
        let avatarUrl: string | null = null;
        if (row.avatar_path) {
          const signed = await db.storage.from('profile-media').createSignedUrl(row.avatar_path, 1800);
          avatarUrl = signed.data?.signedUrl ?? null;
        }
        return { id: row.follower_id, full_name: row.full_name, username: row.username, avatar_url: avatarUrl };
      }));
      setPublicFollowerCount(Number(countResult.data ?? 0));
      setPublicFollowers(refreshedFollowers);
      const avatarInput = document.getElementById('avatar-file') as HTMLInputElement | null;
      if (avatarInput) avatarInput.value = '';
      showMessage('Perfil actualizado.');
    } catch (err: unknown) { showError(getErrorMessage(err, 'No se pudo guardar el perfil.')); }
    finally { setBusy(false); }
  };

  const createChallenge = async (event: FormEvent) => {
    event.preventDefault(); if (!db || !user || !gymId) return;
    setBusy(true);
    try {
      const { error: insertError } = await db.from('challenges').insert({
        gym_id: gymId, created_by: user.id, title: challengeTitle.trim(),
        description: challengeDescription.trim(), starts_at: challengeStart, ends_at: challengeEnd,
        status: 'active', challenge_type: 'custom',
      });
      if (insertError) throw insertError;
      setChallengeTitle(''); setChallengeDescription('');
      const { data, error: queryError } = await db.from('challenges')
        .select('id,title,description,starts_at,ends_at,status,reward').eq('gym_id', gymId)
        .in('status', ['active','draft']).order('starts_at');
      if (queryError) throw queryError;
      setChallenges(data ?? []); showMessage('Reto publicado para los socios.');
    } catch (err: unknown) { showError(getErrorMessage(err, 'No se pudo crear el reto.')); }
    finally { setBusy(false); }
  };

  const addAccessMapping = async (event: FormEvent) => {
    event.preventDefault();
    if (!db || !gymId || !isAdmin || !mappingUserId || !externalMemberRef.trim()) return;
    setSavingAccessMapping(true);
    try {
      const { error: insertError } = await db.from('gym_access_credentials').insert({
        gym_id: gymId, user_id: mappingUserId, external_member_ref: externalMemberRef.trim(), status: 'active',
      });
      if (insertError) throw insertError;
      setExternalMemberRef('');
      await loadAccessMappings(db, gymId);
      showMessage('Identificador de acceso vinculado al socio.');
    } catch (err: unknown) { showError(getErrorMessage(err, 'No se pudo vincular el identificador.')); }
    finally { setSavingAccessMapping(false); }
  };

  const revokeAccessMapping = async (mappingId: string) => {
    if (!db || !isAdmin) return;
    const { error: updateError } = await db.from('gym_access_credentials').update({ status: 'revoked' }).eq('id', mappingId);
    if (updateError) { showError(updateError.message); return; }
    await loadAccessMappings(db, gymId);
    showMessage('Identificador revocado. Ya no registrará asistencias.');
  };

  const generateAccessSecret = async () => {
    if (!db || !gymId || !isAdmin) return;
    setGeneratingAccessSecret(true);
    try {
      const randomBytes = crypto.getRandomValues(new Uint8Array(32));
      const secret = Array.from(randomBytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
      const { error: rpcError } = await db.rpc('set_gym_access_secret_hash', { p_gym_id: gymId, p_secret_hash: secret });
      if (rpcError) throw rpcError;
      setAccessSecret(secret);
      showMessage('Clave creada. Cópiala y guárdala ahora; no volverá a mostrarse.');
    } catch (err: unknown) { showError(getErrorMessage(err, 'No se pudo generar la clave.')); }
    finally { setGeneratingAccessSecret(false); }
  };

const createTestAttendance = async () => {
  if (!gymId || !isAdmin || !testAttendanceUserId || testingAttendance) return;

  setTestingAttendance(true);
  try {
    const response = await fetch('/api/admin/test-attendance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ gymId, userId: testAttendanceUserId }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'No se pudo registrar la entrada de prueba.');
    showMessage(`Entrada de prueba registrada a las ${new Date(result.occurredAt).toLocaleTimeString('es-MX')}. La sesión quedó abierta.`);
  } catch (err: unknown) {
    showError(getErrorMessage(err, 'No se pudo registrar la entrada de prueba.'));
  } finally {
    setTestingAttendance(false);
  }
};

const loadScreenDevices = async () => {
  if (!db || !gymId || !isAdmin) return;

  setLoadingScreenDevices(true);

  try {
    const response = await fetch(
      `/api/display/devices?gymId=${encodeURIComponent(gymId)}`,
      { cache: 'no-store' },
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || 'No se pudieron cargar las pantallas.');
    }

    setScreenDevices(result.devices ?? []);
  } catch (err: unknown) {
    showError(getErrorMessage(err, 'Error al cargar las pantallas.'));
  } finally {
    setLoadingScreenDevices(false);
  }
};

const generateScreenPairingCode = async () => {
  if (!gymId || !isAdmin || !screenDeviceName.trim()) return;

  setGeneratingScreenCode(true);
  setScreenPairingCode('');
  setScreenPairingExpires('');

  try {
    const response = await fetch('/api/display/pairing-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gymId,
        deviceName: screenDeviceName.trim(),
      }),
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || 'No se pudo generar el código.');
    }

    setScreenPairingCode(result.code);
    setScreenPairingExpires(result.expiresAt);
    showMessage('Código generado. Utilízalo en la televisión antes de que venza.');
  } catch (err: unknown) {
    showError(getErrorMessage(err, 'Error al generar el código.'));
  } finally {
    setGeneratingScreenCode(false);
  }
};

const revokeScreenDevice = async (deviceId: string) => {
  if (!isAdmin || revokingScreenDevice) return;

  if (!window.confirm('¿Revocar esta pantalla? Se cerrará su acceso inmediatamente.')) {
    return;
  }

  setRevokingScreenDevice(deviceId);

  try {
    const response = await fetch('/api/display/devices/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId }),
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || 'No se pudo revocar la pantalla.');
    }

    setScreenDevices((devices) =>
      devices.map((device) =>
        device.id === deviceId
          ? { ...device, status: 'revoked', revoked_at: new Date().toISOString() }
          : device,
      ),
    );

    showMessage('Pantalla revocada correctamente.');
  } catch (err: unknown) {
    showError(getErrorMessage(err, 'Error al revocar la pantalla.'));
  } finally {
    setRevokingScreenDevice('');
  }
};

  const reviewLift = async (liftId: string, status: 'approved' | 'rejected') => {
    if (!db || !user) return;
    const { error: updateError } = await db.from('lift_submissions').update({
      status, verifier_id: user.id, verified_at: new Date().toISOString(),
    }).eq('id', liftId);
    if (updateError) { showError(updateError.message); return; }
    setLifts((rows) => rows.filter((row) => row.id !== liftId));
    await loadRankings(db, gymId, activeGym?.timezone);
    showMessage(status === 'approved' ? 'Marca verificada y añadida al ranking.' : 'Marca rechazada.');
  };

  const signOut = async () => { setAccessSecret(''); setGymMembers([]); setAccessMappings([]); if (db) await db.auth.signOut(); };
  const streak = useMemo(() => calculateStreak(sessions, activeGym?.timezone), [sessions, activeGym?.timezone]);
  const validSessions = sessions.filter((session) => session.valid_session && session.exit_at);
  const today = new Date();
  const monthName = today.toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });

  if (!configured) return <SetupScreen />;
  if (!user) return <AuthScreen mode={authMode} setMode={setAuthMode} email={email} setEmail={setEmail} password={password} setPassword={setPassword} fullName={fullName} setFullName={setFullName} onSubmit={handleAuth} busy={busy} error={error} message={message} />;

  if (!memberships.length && !isPlatformAdmin) return (
    <div className="auth-wrap">
      <div className="auth-visual"><Brand /><div><div className="eyebrow">TU COMUNIDAD EMPIEZA AQUÍ</div><h1 className="auth-title">El gym es más que <span>entrenar.</span></h1><p className="auth-copy">Solicita registrar tu gimnasio o entra a una comunidad con tu código de invitación.</p></div><div className="auth-foot">GYM SOCIAL · Plataforma fitness</div></div>
      <div className="auth-form-side"><div className="auth-form"><h1>Conecta tu gimnasio</h1><p>Elige cómo quieres comenzar.</p>
        <form className="form-stack" onSubmit={submitGymRequest}><div className="field"><label>Nombre comercial del gimnasio</label><input className="input" value={gymName} onChange={(e) => setGymName(e.target.value)} placeholder="Nombre del gimnasio" minLength={2} maxLength={100} required /></div><div className="field"><label>Dirección física</label><input className="input" value={gymAddress} onChange={(e) => setGymAddress(e.target.value)} placeholder="Calle, número, colonia, ciudad" minLength={5} maxLength={250} required /></div><div className="settings-grid"><div className="field"><label>Teléfono de contacto</label><input className="input" type="tel" value={gymPhone} onChange={(e) => setGymPhone(e.target.value)} placeholder="Teléfono del gimnasio" minLength={7} maxLength={25} required /></div><div className="field"><label>Responsable del establecimiento</label><input className="input" value={gymContactName} onChange={(e) => setGymContactName(e.target.value)} placeholder="Nombre del encargado" minLength={2} maxLength={100} required /></div></div><div className="field"><label>Enlace de página web o red social oficial (opcional)</label><input className="input" type="url" value={gymWebsite} onChange={(e) => setGymWebsite(e.target.value)} placeholder="https://..." maxLength={300} /></div><button className="btn btn-lime btn-block" disabled={busy}>{busy ? 'Enviando…' : 'Enviar solicitud'}</button></form>
        <div className="divider" /><form className="form-stack" onSubmit={joinGym}><div className="field"><label>Unirme con código</label><input className="input" value={inviteCode} onChange={(e) => setInviteCode(e.target.value.toUpperCase())} placeholder="Ej. A8F31C2D" required /></div><button className="btn btn-soft btn-block" disabled={busy}>Unirme a un gimnasio</button></form>
        <p className="footnote">Las solicitudes se revisan antes de publicar un gimnasio. Proporciona datos de contacto y dirección para facilitar la verificación. Solo el administrador general puede aprobar establecimientos. También puedes unirte con un código.</p>
        {ownGymRequest && <div className="notice" style={{ marginTop: 12 }}><strong>Tu última solicitud: {ownGymRequest.gym_name}</strong><div className="small-note" style={{ marginTop: 5 }}>Estado: {ownGymRequest.status === 'pending' ? 'Pendiente de revisión' : ownGymRequest.status === 'approved' ? 'Aprobada' : 'Rechazada'}</div>{ownGymRequest.review_note && <div className="small-note" style={{ marginTop: 5 }}>Observaciones: {ownGymRequest.review_note}</div>}</div>}
        {error && <div className="error">{error}</div>}{message && <div className="success">{message}</div>}
        <button className="btn btn-outline btn-block" style={{ marginTop: 18 }} onClick={signOut}>Cerrar sesión</button>
      </div></div></div>
  );

  const changeGym = (value: string) => { setGymId(value); setAccessSecret(''); setGymMembers([]); setAccessMappings([]); setTestAttendanceUserId(''); setSection('community'); };

  return (
    <div className="shell">
      <header className="topbar"><Brand /><div className="top-right">{memberships.length > 0 && <button type="button" className="btn btn-lime btn-small" onClick={() => setShowAddGymForm((open) => !open)}>{showAddGymForm ? "Cerrar" : "+ Añadir gimnasio"}</button>}
        {memberships.length > 1 && <select className="select gym-select" value={gymId} onChange={(e) => changeGym(e.target.value)} aria-label="Seleccionar gimnasio">{memberships.map((m) => <option key={m.gym_id} value={m.gym_id}>{m.gym.name}</option>)}</select>}
        <span className="pill">{profile?.full_name ?? user.email}</span><button className="btn btn-outline btn-small" onClick={signOut}>Salir</button>
      </div></header>
      <div className="layout">
        <aside className="sidebar"><div className="gym-card"><strong>{activeGym?.name ?? 'Tu gimnasio'}</strong><small>{isStaff ? 'Administración' : 'Comunidad de socios'}</small></div>
          <div className="nav-label">Comunidad</div><nav className="nav-list">
            <NavButton active={section === 'community'} onClick={() => setSection('community')} symbol="▦">Comunidad</NavButton>
            <NavButton active={section === 'home'} onClick={() => setSection('home')} symbol="⌂">Mi actividad</NavButton>
            <NavButton active={section === 'rankings'} onClick={() => setSection('rankings')} symbol="↗">Rankings</NavButton>
            <NavButton active={section === 'profile'} onClick={() => { setProfileEditing(false); setSection('profile'); }} symbol="◉">Mi perfil</NavButton>
            <NavButton active={section === 'follows'} onClick={() => setSection('follows')} symbol="♡">Quién te quiere seguir{incomingFollowRequests.length > 0 ? ` · ${incomingFollowRequests.length}` : ''}</NavButton>
          </nav>
          {isStaff && <><div className="nav-label">Gimnasio</div><nav className="nav-list"><NavButton active={section === 'gym'} onClick={() => setSection('gym')} symbol="▣">Administración</NavButton></nav></>}
          {isPlatformAdmin && <><div className="nav-label">Plataforma</div><nav className="nav-list"><NavButton active={section === 'platform'} onClick={() => setSection('platform')} symbol="✓">Verificar gimnasios</NavButton></nav></>}
          <div className="side-foot">GYM SOCIAL<br/>Entrena. Conecta. Progresa.</div>
        </aside>
        <main className="main">
          {error && <div className="error" style={{ marginBottom: 14 }}>{error}</div>}
          {message && <div className="success" style={{ marginBottom: 14 }}>{message}</div>}
          {showAddGymForm && memberships.length > 0 && <section className="card" style={{ marginBottom: 14 }}>
            <div className="card-head"><div><h2>Añadir otro gimnasio</h2><div className="sub">Introduce el código de invitación para asociar otro gimnasio a esta misma cuenta.</div></div></div>
            <form className="settings-grid" onSubmit={joinGym}>
              <div className="field"><label>Código de invitación</label><input className="input" value={inviteCode} onChange={(e) => setInviteCode(e.target.value.toUpperCase())} placeholder="Ej. A8F31C2D" required /></div>
              <div className="field" style={{ alignSelf: 'end' }}><button className="btn btn-lime" disabled={busy}>{busy ? 'Uniendo…' : 'Añadir gimnasio'}</button></div>
            </form>
          </section>}
          {section === 'community' && (viewedProfile
            ? <MemberProfileSection profile={viewedProfile} posts={memberProfilePosts} challenges={memberProfileChallenges} lifts={memberProfileLifts} outgoingFollow={outgoingFollow} incomingFollow={incomingFollow}
                busy={profileActionBusy} onBack={closeMemberProfile} onFollow={sendFollowRequest} onRespond={respondToFollowRequest} />
            : <CommunitySection posts={posts} profile={profile} postText={postText} setPostText={setPostText} postFile={postFile} setPostFile={setPostFile} publishing={publishing} onPublish={publishPost} onLike={toggleLike} onOpenProfile={openMemberProfile} gymName={activeGym?.name ?? ''} />)}
          {section === 'home' && <ActivitySection sessions={sessions} validSessions={validSessions} streak={streak} challenges={challenges} monthName={monthName} />}
          {section === 'rankings' && <RankingsSection exercise={exercise} setExercise={(value: string) => setExercise(value)} category={category} setCategory={(value: string) => setCategory(value)} rankings={rankings} monthName={monthName} liftExercise={liftExercise} setLiftExercise={setLiftExercise} liftCategory={liftCategory} setLiftCategory={setLiftCategory} liftWeight={liftWeight} setLiftWeight={setLiftWeight} liftBodyweight={liftBodyweight} setLiftBodyweight={setLiftBodyweight} liftFile={liftFile} setLiftFile={setLiftFile} onSubmitLift={submitLift} submittingLift={submittingLift} />}
          {section === 'follows' && <FollowInboxSection requests={incomingFollowRequests} loading={loadingFollowRequests} busy={profileActionBusy} onRespond={respondToInboxRequest} onOpenProfile={openMemberProfile} />}
          {section === 'profile' && (profileEditing
            ? <ProfileSection onCancel={() => setProfileEditing(false)} profile={profile} avatarFile={avatarFile} setAvatarFile={setAvatarFile} bio={bio} setBio={setBio} instagram={instagram} setInstagram={setInstagram} tiktok={tiktok} setTiktok={setTiktok} visibility={visibility} setVisibility={setVisibility} screenOptIn={screenOptIn} setScreenOptIn={setScreenOptIn} activities={activities} setActivities={setActivities} showChallenges={showChallenges} setShowChallenges={setShowChallenges} showRankings={showRankings} setShowRankings={setShowRankings} onSave={saveProfile} busy={busy} />
            : <ProfileOverviewSection profile={profile} followerCount={publicFollowerCount} followers={publicFollowers} posts={posts.filter((post) => post.author_id === user?.id)} sessions={sessions} lifts={ownLifts} challenges={challenges.filter((challenge) => joinedChallengeIds.includes(challenge.id))} activities={activities} showChallenges={showChallenges} showRankings={showRankings} onEdit={() => setProfileEditing(true)} onOpenProfile={openMemberProfile} />)}
          {section === 'gym' && isStaff && <GymAdminSection gym={activeGym} inviteCode={gymInviteCodes[gymId] ?? ''} isAdmin={isAdmin} accessSecret={accessSecret} onGenerateAccessSecret={generateAccessSecret} generatingAccessSecret={generatingAccessSecret} gymMembers={gymMembers} accessMappings={accessMappings} mappingUserId={mappingUserId} setMappingUserId={setMappingUserId} externalMemberRef={externalMemberRef} setExternalMemberRef={setExternalMemberRef} onAddAccessMapping={addAccessMapping} onRevokeAccessMapping={revokeAccessMapping} savingAccessMapping={savingAccessMapping} lifts={lifts} onReviewLift={reviewLift} challenges={challenges} challengeTitle={challengeTitle} setChallengeTitle={setChallengeTitle} challengeDescription={challengeDescription} setChallengeDescription={setChallengeDescription} challengeStart={challengeStart} setChallengeStart={setChallengeStart} challengeEnd={challengeEnd} setChallengeEnd={setChallengeEnd} onCreateChallenge={createChallenge}
          isStaff={isStaff}
          busy={busy}
          screenDevices={screenDevices}
screenDeviceName={screenDeviceName}
setScreenDeviceName={setScreenDeviceName}
screenPairingCode={screenPairingCode}
screenPairingExpires={screenPairingExpires}
loadingScreenDevices={loadingScreenDevices}
generatingScreenCode={generatingScreenCode}
revokingScreenDevice={revokingScreenDevice}
onLoadScreenDevices={loadScreenDevices}
onGenerateScreenPairingCode={generateScreenPairingCode}
onRevokeScreenDevice={revokeScreenDevice}
testAttendanceUserId={testAttendanceUserId}
setTestAttendanceUserId={setTestAttendanceUserId}
testingAttendance={testingAttendance}
onCreateTestAttendance={createTestAttendance}
          />}
          {section === 'platform' && isPlatformAdmin && <PlatformAdminSection requests={platformRequests} reviewingRequestId={reviewingRequestId} onReview={reviewGymRequest} />}
        </main>
      </div>
    </div>
  );
}


function PlatformAdminSection({ requests, reviewingRequestId, onReview }: {
  requests: PlatformGymRequest[];
  reviewingRequestId: string;
  onReview: (requestId: string, decision: 'approved' | 'rejected') => void;
}) {
  return <>
    <div className="page-head">
      <div><div className="eyebrow">CONTROL CENTRAL DE GYM SOCIAL</div><h1>Verificación de gimnasios.</h1><p>Solo el administrador general puede autorizar nuevos establecimientos.</p></div>
      <span className="pill">{requests.length} pendientes</span>
    </div>
    {requests.length === 0 ? <div className="empty"><strong>No hay solicitudes pendientes.</strong>Cuando una persona solicite registrar un gimnasio, aparecerá aquí para tu revisión.</div> : <div className="stack">{requests.map((request) => <section className="card" key={request.request_id}>
      <div className="card-head"><div><h2>{request.gym_name}</h2><div className="sub">Solicitante: {request.requester_name || 'Nombre no disponible'}{request.requester_email ? ` · ${request.requester_email}` : ''}</div><div className="small-note">Solicitud recibida: {niceDate(request.created_at)}</div><div className="small-note" style={{ marginTop: 8 }}>Responsable: {request.responsible_name} · Teléfono: {request.contact_phone}</div><div className="small-note">Dirección: {request.gym_address}</div>{request.website_or_social && <div className="small-note">Sitio o red social: <a href={request.website_or_social} target="_blank" rel="noreferrer">{request.website_or_social}</a></div>}</div><span className="badge">Pendiente</span></div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-lime" disabled={Boolean(reviewingRequestId)} onClick={() => onReview(request.request_id, 'approved')}>{reviewingRequestId === request.request_id ? 'Procesando…' : 'Aprobar gimnasio'}</button>
        <button type="button" className="btn btn-outline" disabled={Boolean(reviewingRequestId)} onClick={() => onReview(request.request_id, 'rejected')}>Rechazar</button>
      </div>
    </section>)}</div>}
    <p className="footnote">Al aprobar, GYM SOCIAL crea el establecimiento y asigna al solicitante el rol de propietario. Rechazar una solicitud no crea un gimnasio ni una membresía.</p>
  </>;
}

function Brand() {
  return <div className="brand"><div className="brand-mark">GS</div><div><div className="brand-name">GYM SOCIAL</div><div className="brand-sub">FITNESS COMMUNITY</div></div></div>;
}
function NavButton({ active, onClick, symbol, children }: { active: boolean; onClick: () => void; symbol: string; children: ReactNode }) {
  return <button className={`nav-btn ${active ? 'active' : ''}`} onClick={onClick}><span className="nav-symbol">{symbol}</span>{children}</button>;
}
function SetupScreen() {
  return <div className="auth-wrap"><div className="auth-visual"><Brand /><div><div className="eyebrow">CONFIGURACIÓN INICIAL</div><h1 className="auth-title">Tu comunidad. <span>Tu gimnasio.</span></h1><p className="auth-copy">La aplicación ya está preparada. Falta conectar las credenciales del proyecto Supabase.</p></div><div className="auth-foot">GYM SOCIAL · Plataforma fitness</div></div><div className="auth-form-side"><div className="auth-form"><h1>Conecta la base de datos</h1><p>Configura las variables de entorno para activar el registro y el almacenamiento real.</p><div className="notice">Copia <b>.env.example</b> como <b>.env.local</b> y agrega la URL del proyecto y la clave publicable de Supabase. Después ejecuta el SQL de <b>supabase/migrations</b>.</div><p className="footnote">No pegues claves secretas ni la service role key en el navegador. La app solo utiliza la clave publicable; el registro de accesos del gimnasio se diseñará para ejecutarse desde un servidor o Edge Function confiable.</p><a className="btn btn-lime btn-block" href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">Abrir Supabase</a></div></div></div>;
}
function AuthScreen(props: { mode: 'login' | 'signup'; setMode: (mode: 'login' | 'signup') => void; email: string; setEmail: (value: string) => void; password: string; setPassword: (value: string) => void; fullName: string; setFullName: (value: string) => void; onSubmit: (event: FormEvent) => void; busy: boolean; error: string; message: string }) {
  return <div className="auth-wrap"><div className="auth-visual"><Brand /><div><div className="eyebrow">UNA NUEVA FORMA DE VIVIR EL GYM</div><h1 className="auth-title">Entrena.<br/>Conecta.<br/><span>Progresa.</span></h1><p className="auth-copy">Tu entrenamiento tiene una comunidad. Comparte tus sesiones, sigue tu progreso y compite dentro de tu gimnasio.</p></div><div className="auth-foot">GYM SOCIAL · FITNESS COMMUNITY</div></div><div className="auth-form-side"><div className="auth-form"><div className="eyebrow">BIENVENIDO A GYM SOCIAL</div><h1>{props.mode === 'login' ? 'Inicia sesión' : 'Crea tu cuenta'}</h1><p>Accede a la comunidad de tu gimnasio.</p><div className="auth-switch"><button type="button" className={props.mode === 'login' ? 'active' : ''} onClick={() => props.setMode('login')}>Entrar</button><button type="button" className={props.mode === 'signup' ? 'active' : ''} onClick={() => props.setMode('signup')}>Registrarme</button></div><form className="form-stack" onSubmit={props.onSubmit}>{props.mode === 'signup' && <div className="field"><label>Nombre</label><input className="input" value={props.fullName} onChange={(e) => props.setFullName(e.target.value)} placeholder="Tu nombre" required maxLength={80}/></div>}<div className="field"><label>Correo electrónico</label><input className="input" type="email" value={props.email} onChange={(e) => props.setEmail(e.target.value)} placeholder="tu@correo.com" required autoComplete="email"/></div><div className="field"><label>Contraseña</label><input className="input" type="password" value={props.password} onChange={(e) => props.setPassword(e.target.value)} placeholder="Mínimo 8 caracteres" minLength={8} required autoComplete={props.mode === 'login' ? 'current-password' : 'new-password'}/></div><button type="submit" className="btn btn-lime btn-block" disabled={props.busy}>{props.busy ? 'Procesando…' : props.mode === 'login' ? 'Entrar' : 'Crear cuenta'}</button></form>{props.error && <div className="error" style={{ marginTop: 14 }}>{props.error}</div>}{props.message && <div className="success" style={{ marginTop: 14 }}>{props.message}</div>}<p className="footnote">Al continuar aceptas las reglas de comunidad y el aviso de privacidad del servicio.</p></div></div></div>;
}
type CommunitySectionProps = { posts: FeedPost[]; profile: Profile | null; postText: string; setPostText: (value: string) => void; postFile: File | null; setPostFile: (value: File | null) => void; publishing: boolean; onPublish: (event: FormEvent) => void; onLike: (post: FeedPost) => void | Promise<void>; onOpenProfile: (profileId: string) => void | Promise<void>; gymName: string };
type MemberProfileSectionProps = { profile: Profile; posts: FeedPost[]; challenges: Challenge[]; lifts: Array<{ id: string; exercise: string; category: string; weight_kg: number; submitted_at: string }>; outgoingFollow: FollowRequest | null; incomingFollow: FollowRequest | null; busy: boolean; onBack: () => void; onFollow: () => void | Promise<void>; onRespond: (decision: 'accepted' | 'rejected') => void | Promise<void> };
type ActivitySectionProps = { sessions: SessionRow[]; validSessions: SessionRow[]; streak: number; challenges: Challenge[]; monthName: string };
type RankingsSectionProps = { exercise: string; setExercise: (value: string) => void; category: string; setCategory: (value: string) => void; rankings: Ranking[]; monthName: string; liftExercise: string; setLiftExercise: (value: string) => void; liftCategory: string; setLiftCategory: (value: string) => void; liftWeight: string; setLiftWeight: (value: string) => void; liftBodyweight: string; setLiftBodyweight: (value: string) => void; liftFile: File | null; setLiftFile: (value: File | null) => void; onSubmitLift: (event: FormEvent) => void; submittingLift: boolean };
type ProfileSectionProps = { onCancel: () => void; profile: Profile | null; avatarFile: File | null; setAvatarFile: (value: File | null) => void; bio: string; setBio: (value: string) => void; instagram: string; setInstagram: (value: string) => void; tiktok: string; setTiktok: (value: string) => void; visibility: string; setVisibility: (value: string) => void; screenOptIn: boolean; setScreenOptIn: (value: boolean) => void; activities: string[]; setActivities: (value: string[]) => void; showChallenges: boolean; setShowChallenges: (value: boolean) => void; showRankings: boolean; setShowRankings: (value: boolean) => void; onSave: (event: FormEvent) => void; busy: boolean };
type ScreenDevice = {
  id: string;
  gym_id: string;
  device_name: string;
  status: 'active' | 'revoked';
  last_seen_at: string | null;
  created_at: string;
  revoked_at: string | null;
};

type GymAdminSectionProps = { gym: Gym | undefined; inviteCode: string; isAdmin: boolean; isStaff: boolean; accessSecret: string; onGenerateAccessSecret: () => void | Promise<void>; generatingAccessSecret: boolean; gymMembers: GymMemberOption[]; accessMappings: AccessMapping[]; mappingUserId: string; setMappingUserId: (value: string) => void; externalMemberRef: string; setExternalMemberRef: (value: string) => void; onAddAccessMapping: (event: FormEvent) => void; onRevokeAccessMapping: (mappingId: string) => void | Promise<void>; savingAccessMapping: boolean; lifts: LiftRow[]; onReviewLift: (liftId: string, status: 'approved' | 'rejected') => void | Promise<void>; challenges: Challenge[]; challengeTitle: string; setChallengeTitle: (value: string) => void; challengeDescription: string; setChallengeDescription: (value: string) => void; challengeStart: string; setChallengeStart: (value: string) => void; challengeEnd: string; setChallengeEnd: (value: string) => void; onCreateChallenge: (event: FormEvent) => void;
busy: boolean;
screenDevices: ScreenDevice[];
screenDeviceName: string;
setScreenDeviceName: (value: string) => void;
screenPairingCode: string;
screenPairingExpires: string;
loadingScreenDevices: boolean;
generatingScreenCode: boolean;
revokingScreenDevice: string;
onLoadScreenDevices: () => void | Promise<void>;
onGenerateScreenPairingCode: () => void | Promise<void>;
onRevokeScreenDevice: (deviceId: string) => void | Promise<void>;
testAttendanceUserId: string;
setTestAttendanceUserId: (value: string) => void;
testingAttendance: boolean;
onCreateTestAttendance: () => void | Promise<void>;
}

function CommunitySection({ posts, profile, postText, setPostText, postFile, setPostFile, publishing, onPublish, onLike, onOpenProfile, gymName }: CommunitySectionProps) {
  return <><div className="page-head"><div><div className="eyebrow">{gymName.toUpperCase()} · COMUNIDAD</div><h1>Lo que pasa en tu gym.</h1><p>Entrenamientos, avances y momentos compartidos por los socios.</p></div><span className="pill">Feed del gimnasio</span></div><div className="feed"><section className="card"><div className="row" style={{ marginBottom: 13 }}><div className="avatar">{initials(profile?.full_name)}</div><div className="grow"><strong style={{ fontSize: 11 }}>{profile?.full_name ?? 'Tu perfil'}</strong><div className="small-note">Comparte algo con tu comunidad.</div></div></div><form className="form-stack" onSubmit={onPublish}><textarea className="textarea" value={postText} onChange={(e) => setPostText(e.target.value)} placeholder="¿Qué entrenaste hoy?" maxLength={500}/><div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}><label className="btn btn-soft btn-small" htmlFor="post-file">＋ Foto o video</label><input id="post-file" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm" hidden onChange={(e) => setPostFile(e.target.files?.[0] ?? null)}/><span className="small-note grow">{postFile ? postFile.name : 'Hasta 100 MB'}</span><button className="btn btn-lime btn-small" disabled={publishing}>{publishing ? 'Publicando…' : 'Publicar'}</button></div></form></section>
    {posts.length === 0 ? <div className="empty"><strong>La comunidad empieza aquí.</strong>Sé el primero en compartir una foto o video de tu entrenamiento.</div> : posts.map((post: FeedPost) => <article className="card post" key={post.id}><div className="post-head"><button type="button" className="avatar" onClick={() => onOpenProfile(post.author_id)} aria-label={`Abrir perfil de ${post.author?.full_name ?? 'socio'}`} style={{ cursor: 'pointer', border: 0, padding: 0, overflow: 'hidden' }}>{post.author?.avatar_url ? <Image src={post.author.avatar_url} alt="Foto de perfil" width={48} height={48} unoptimized style={{ width: '100%', height: '100%', objectFit: 'cover' }}/> : initials(post.author?.full_name)}</button><button type="button" className="grow" onClick={() => onOpenProfile(post.author_id)} style={{ textAlign: 'left', border: 0, background: 'transparent', padding: 0, cursor: 'pointer', color: 'inherit' }}><div className="post-author">{post.author?.full_name ?? 'Socio'}</div><div className="post-date">@{post.author?.username ?? 'socio'} · {niceDate(post.created_at)}</div></button><span className="badge">Socio</span></div>{post.media_url && (post.media_type === 'video' ? <video className="post-video" src={post.media_url} controls playsInline preload="metadata"/> : <Image className="post-image" src={post.media_url} alt="Publicación de un socio" width={1200} height={900} unoptimized style={{ width: '100%', height: 'auto' }}/>)}{post.body && <div className="post-copy">{post.body}</div>}<div className="post-actions"><button className={`like-btn ${post.liked ? 'liked' : ''}`} onClick={() => onLike(post)}>{post.liked ? '♥' : '♡'} Me gusta · {post.likes}</button></div></article>)}</div></>;
}

function MemberProfileSection({ profile, posts, challenges, lifts, outgoingFollow, incomingFollow, busy, onBack, onFollow, onRespond }: MemberProfileSectionProps) {
  const isAccepted = outgoingFollow?.status === 'accepted';
  const isPending = outgoingFollow?.status === 'pending';
  const hasIncomingPending = incomingFollow?.status === 'pending';
  const social = profile.social_links ?? {};
  return <>
    <div className="page-head">
      <div><div className="eyebrow">COMUNIDAD · PERFIL DE SOCIO</div><h1>{profile.full_name || 'Socio'}</h1><p>@{profile.username}</p></div>
      <button type="button" className="btn btn-outline btn-small" onClick={onBack}>Volver a Comunidad</button>
    </div>
    <section className="card">
      <div className="row" style={{ alignItems: 'center', gap: 16, marginBottom: 16 }}>
        <div className="avatar" style={{ width: 76, height: 76, fontSize: 22, flexShrink: 0 }}>
          {profile.avatar_url ? <Image src={profile.avatar_url} alt={`Foto de ${profile.full_name}`} width={76} height={76} unoptimized style={{ width: '100%', height: '100%', objectFit: 'cover' }}/> : initials(profile.full_name)}
        </div>
        <div className="grow"><h2 style={{ margin: 0 }}>{profile.full_name || 'Socio'}</h2><div className="small-note">@{profile.username}</div></div>
      </div>
      {profile.bio && <p className="post-copy">{profile.bio}</p>}
      {(social.instagram || social.tiktok) && <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
        {social.instagram && <a className="btn btn-soft btn-small" href={/^https:\/\//i.test(social.instagram) ? social.instagram : `https://www.instagram.com/${encodeURIComponent(social.instagram.replace(/^@/, ''))}/`} target="_blank" rel="noopener noreferrer">Instagram ↗</a>}
        {social.tiktok && <a className="btn btn-soft btn-small" href={/^https:\/\//i.test(social.tiktok) ? social.tiktok : `https://www.tiktok.com/@${encodeURIComponent(social.tiktok.replace(/^@/, ''))}`} target="_blank" rel="noopener noreferrer">TikTok ↗</a>}
      </div>}
      <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
        {hasIncomingPending ? <><button type="button" className="btn btn-lime" disabled={busy} onClick={() => onRespond('accepted')}>Aceptar solicitud</button><button type="button" className="btn btn-outline" disabled={busy} onClick={() => onRespond('rejected')}>Rechazar</button></> : <>
          <button type="button" className="btn btn-lime" disabled={busy || outgoingFollow?.status === 'blocked'} onClick={onFollow}>{busy ? 'Procesando…' : isAccepted ? 'Dejar de seguir' : isPending ? 'Cancelar solicitud' : outgoingFollow?.status === 'rejected' ? 'Enviar otra solicitud' : 'Seguir'}</button>
          {isAccepted && <span className="badge">Se siguen</span>}{isPending && <span className="badge">Solicitud pendiente</span>}
        </>}
      </div>
      <p className="footnote">La información visible depende de la configuración de privacidad del socio.</p>
    </section>
    {Array.isArray(profile.activities) && profile.activities.length > 0 && <section className="card" style={{ marginTop: 14 }}><div className="card-head"><div><div className="eyebrow">INTERESES</div><h2>Actividades</h2></div></div><div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>{profile.activities.map((activity) => <span className="pill" key={activity}>{activity}</span>)}</div></section>}
    {profile.show_challenges !== false && <section className="card" style={{ marginTop: 14 }}><div className="card-head"><div><div className="eyebrow">PROGRESO</div><h2>Retos</h2></div><span className="pill">{challenges.length}</span></div>{challenges.length ? <div className="stack">{challenges.map((challenge) => <article key={challenge.id} className="card" style={{ padding: 14 }}><strong>{challenge.title}</strong><p className="small-note">{challenge.description || 'Reto del gimnasio.'}</p><span className="small-note">Termina {niceDate(challenge.ends_at)}</span></article>)}</div> : <p className="small-note">Aún no participa en retos de este gimnasio.</p>}</section>}
    {profile.show_rankings !== false && <section className="card" style={{ marginTop: 14 }}><div className="card-head"><div><div className="eyebrow">COMPETENCIA</div><h2>Marcas verificadas</h2></div><span className="pill">{lifts.length}</span></div>{lifts.length ? <div className="stack">{lifts.slice(0, 8).map((lift) => <div className="row" key={lift.id} style={{ justifyContent: 'space-between' }}><div><strong>{lift.exercise}</strong><div className="small-note">{lift.category} · {niceDate(lift.submitted_at)}</div></div><strong>{Number(lift.weight_kg).toLocaleString('es-MX')} kg</strong></div>)}</div> : <p className="small-note">Todavía no tiene marcas verificadas.</p>}</section>}
    <section className="card" style={{ marginTop: 14 }}><div className="card-head"><div><div className="eyebrow">COMUNIDAD</div><h2>Publicaciones</h2><p className="small-note">Contenido compartido en este gimnasio.</p></div><span className="pill">{posts.length}</span></div>
      {posts.length ? <div className="stack">{posts.map((post) => <article className="card post" key={post.id}>{post.media_url && (post.media_type === 'video' ? <video className="post-video" src={post.media_url} controls playsInline preload="metadata"/> : <Image className="post-image" src={post.media_url} alt="Publicación del socio" width={1200} height={900} unoptimized style={{ width: '100%', height: 'auto' }}/>)}{post.body && <div className="post-copy">{post.body}</div>}<div className="post-date">{niceDate(post.created_at)}</div></article>)}</div> : <p className="small-note">Este socio todavía no ha compartido publicaciones visibles.</p>}
    </section>
  </>;
}

function FollowInboxSection({ requests, loading, busy, onRespond, onOpenProfile }: { requests: FollowInboxItem[]; loading: boolean; busy: boolean; onRespond: (request: FollowInboxItem, decision: 'accepted' | 'rejected') => void | Promise<void>; onOpenProfile: (profileId: string) => void | Promise<void> }) {
  return <>
    <div className="page-head"><div><div className="eyebrow">COMUNIDAD · SEGUIDORES</div><h1>Quién te quiere seguir</h1><p>Solicitudes recibidas en el gimnasio que tienes seleccionado.</p></div><span className="pill">{requests.length} pendientes</span></div>
    <section className="card">
      {loading ? <div className="empty">Cargando solicitudes…</div> : requests.length === 0 ? <div className="empty"><strong>No tienes solicitudes pendientes.</strong>Cuando alguien quiera seguirte en este gimnasio, aparecerá aquí.</div> : <div className="stack">{requests.map((request) => <article className="row" key={`${request.gym_id}:${request.follower_id}`} style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div className="row grow" style={{ minWidth: 180 }}>
          <button type="button" className="avatar" onClick={() => void onOpenProfile(request.follower_id)} aria-label={`Abrir perfil de ${request.profile.full_name || request.profile.username}`} style={{ overflow: 'hidden', flexShrink: 0, cursor: 'pointer', border: 0, padding: 0 }}>
            {request.profile.avatar_url ? <Image src={request.profile.avatar_url} alt={`Foto de ${request.profile.full_name}`} width={44} height={44} unoptimized style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : initials(request.profile.full_name)}
          </button>
          <div>
            <button type="button" onClick={() => void onOpenProfile(request.follower_id)} style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer', color: 'inherit', textAlign: 'left', fontWeight: 800 }}>
              {request.profile.full_name || 'Socio'}
            </button>
            <div className="small-note">@{request.profile.username} · {niceDate(request.created_at)}</div>
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}><button type="button" className="btn btn-lime btn-small" disabled={busy} onClick={() => onRespond(request, 'accepted')}>Aceptar</button><button type="button" className="btn btn-outline btn-small" disabled={busy} onClick={() => onRespond(request, 'rejected')}>Rechazar</button></div>
      </article>)}</div>}
    </section>
  </>;
}

function ActivitySection({ sessions, validSessions, streak, challenges, monthName }: ActivitySectionProps) {
  return <><div className="page-head"><div><div className="eyebrow">TU PROGRESO</div><h1>Mi actividad.</h1><p>Tu constancia empieza dentro del gimnasio.</p></div><span className="pill">{monthName}</span></div><div className="stat-grid"><div className="stat"><div className="stat-label">Racha actual <span>✳</span></div><div className="stat-value">{streak}<span style={{ fontSize: 12 }}> días</span></div><div className="stat-note">Un día flexible entre sesiones</div></div><div className="stat"><div className="stat-label">Sesiones válidas</div><div className="stat-value">{validSessions.length}</div><div className="stat-note">30 minutos o más</div></div><div className="stat"><div className="stat-label">Registros recientes</div><div className="stat-value">{sessions.length}</div><div className="stat-note">Últimos 90 registros</div></div></div><section className="card"><div className="card-head"><div><h2>Asistencia automática</h2><div className="sub">La entrada y la salida se registran desde el control de acceso del gimnasio.</div></div><span className="badge">Automático</span></div><div className="notice">No necesitas marcar tu asistencia ni pedir confirmación. Una sesión cuenta si el sistema detecta entrada y salida con al menos 30 minutos de diferencia.</div><div className="footnote">La conexión con torniquetes/lectores físicos se activa por gimnasio. Si un establecimiento no dispone de salida digital, deberá instalar un método compatible.</div></section><section className="card"><div className="card-head"><div><h2>Historial</h2><div className="sub">Tus sesiones detectadas por el sistema.</div></div></div>{sessions.length === 0 ? <div className="empty">Todavía no hay sesiones registradas.</div> : <div className="stack">{sessions.map((session: SessionRow) => <div className="row" key={session.id}><div className="grow"><strong style={{ fontSize: 11 }}>{niceDate(session.entry_at)}</strong><div className="small-note">{new Date(session.entry_at).toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit'})} — {session.exit_at ? new Date(session.exit_at).toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit'}) : 'Sesión abierta'}</div></div><span className="badge">{session.exit_at ? `${session.duration_minutes ?? 0} min` : 'En curso'}</span><span className="small-note">{session.valid_session ? 'Válida' : session.exit_at ? 'Menos de 30 min' : 'Pendiente'}</span></div>)}</div>}</section><section className="card"><div className="card-head"><div><h2>Retos del gimnasio</h2><div className="sub">Desafíos publicados por la administración.</div></div></div>{challenges.length === 0 ? <div className="empty">Aún no hay retos activos.</div> : <div className="stack">{challenges.map((challenge: Challenge) => <div className="rank-item" key={challenge.id}><div className="rank-number">✳</div><div className="grow"><div className="rank-name">{challenge.title}</div><div className="rank-category">{challenge.description}</div></div><span className="badge">{niceDate(challenge.ends_at)}</span></div>)}</div>}</section></>;
}
function RankingsSection({ exercise, setExercise, category, setCategory, rankings, monthName, liftExercise, setLiftExercise, liftCategory, setLiftCategory, liftWeight, setLiftWeight, liftBodyweight, setLiftBodyweight, liftFile, setLiftFile, onSubmitLift, submittingLift }: RankingsSectionProps) {
  const leader = rankings[0];
  return <><div className="page-head"><div><div className="eyebrow">COMPETENCIA DEL GIMNASIO</div><h1>Rankings.</h1><p>Marcas verificadas de {monthName}.</p></div><span className="pill">Actualización mensual</span></div><section className="card"><div className="settings-grid"><div className="field"><label>Ejercicio</label><select className="select" value={exercise} onChange={(e) => setExercise(e.target.value)}>{EXERCISES.map((value) => <option key={value}>{value}</option>)}</select></div><div className="field"><label>Categoría</label><select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>{EXERCISE_CATEGORIES.map((value) => <option key={value}>{value}</option>)}</select></div></div></section>
  <div className="ranking-layout" style={{ marginTop: 14 }}><section className="card"><div className="card-head"><div><h2>Levantamiento líder</h2><div className="sub">La mejor marca verificada del mes.</div></div><span className="badge">Top 01</span></div>{leader?.video_url ? <video className="post-video" style={{ borderRadius: 12, maxHeight: 360 }} src={leader.video_url} controls playsInline preload="metadata"/> : <div className="empty">El video del primer lugar aparecerá cuando exista una marca aprobada.</div>}{leader && <div style={{ marginTop: 13 }}><div className="rank-name">{leader.profile?.full_name ?? 'Socio'} · {leader.best_weight_kg} kg</div><div className="rank-category">{exercise} · {category}</div></div>}</section>
  <section className="card"><div className="card-head"><div><h2>{exercise}</h2><div className="sub">{category} · {monthName}</div></div><span className="badge">Verificado</span></div>{rankings.length === 0 ? <div className="empty"><strong>El ranking se está formando.</strong>Las marcas aparecen cuando el personal del gimnasio verifica los levantamientos.</div> : <div className="rank-list">{rankings.map((row: Ranking,index: number) => <div className="rank-item" key={row.user_id}><div className="rank-number">{String(index+1).padStart(2,'0')}</div><div className="avatar">{initials(row.profile?.full_name)}</div><div className="grow"><div className="rank-name">{row.profile?.full_name ?? 'Socio'}</div><div className="rank-category">@{row.profile?.username ?? 'socio'}</div></div><div className="rank-weight">{row.best_weight_kg} kg</div></div>)}</div>}<p className="footnote">El ranking se renueva cada mes. El historial de campeones se conservará.</p></section></div>
  <section className="card" style={{ marginTop: 14 }}><div className="card-head"><div><h2>Enviar una marca</h2><div className="sub">Sube el video del levantamiento para revisión del gimnasio.</div></div><span className="badge">Revisión requerida</span></div><form className="form-stack" onSubmit={onSubmitLift}><div className="settings-grid"><div className="field"><label>Ejercicio</label><select className="select" value={liftExercise} onChange={(e) => setLiftExercise(e.target.value)}>{EXERCISES.map((value) => <option key={value}>{value}</option>)}</select></div><div className="field"><label>Categoría</label><select className="select" value={liftCategory} onChange={(e) => setLiftCategory(e.target.value)}>{EXERCISE_CATEGORIES.map((value) => <option key={value}>{value}</option>)}</select></div><div className="field"><label>Peso levantado (kg)</label><input className="input" type="number" min="1" step="0.5" value={liftWeight} onChange={(e) => setLiftWeight(e.target.value)} required/></div><div className="field"><label>Peso corporal (kg) · opcional</label><input className="input" type="number" min="1" step="0.1" value={liftBodyweight} onChange={(e) => setLiftBodyweight(e.target.value)}/></div></div><div className="field"><label>Video del levantamiento</label><input id="lift-video" className="input" type="file" accept="video/mp4,video/quicktime,video/webm" onChange={(e) => setLiftFile(e.target.files?.[0] ?? null)} required/><span className="small-note">{liftFile ? `${liftFile.name} · máximo 100 MB` : "Máximo 100 MB. La marca queda pendiente hasta su validación."}</span></div><button className="btn btn-lime" disabled={submittingLift}>{submittingLift ? 'Enviando…' : 'Enviar para verificación'}</button></form></section></>;
}
const ACTIVITY_OPTIONS = ['Musculación', 'CrossFit', 'Calistenia', 'Powerlifting', 'Halterofilia', 'Running', 'Trail running', 'Ciclismo', 'Mountain bike', 'Natación', 'Triatlón', 'Boxeo', 'Kickboxing', 'Muay Thai', 'Artes marciales', 'Jiu-jitsu', 'MMA', 'Fútbol', 'Básquetbol', 'Voleibol', 'Tenis', 'Pádel', 'Yoga', 'Pilates', 'Movilidad', 'Senderismo', 'Escalada', 'Baile', 'Atletismo', 'Remo', 'Gimnasia', 'Danza', 'Fotografía', 'Música', 'Lectura', 'Cocina', 'Pintura', 'Videojuegos'];
function ProfileSection({ onCancel, profile, avatarFile, setAvatarFile, bio, setBio, instagram, setInstagram, tiktok, setTiktok, visibility, setVisibility, screenOptIn, setScreenOptIn, activities, setActivities, showChallenges, setShowChallenges, showRankings, setShowRankings, onSave, busy }: ProfileSectionProps) {
  const [customActivity, setCustomActivity] = useState('');
  const toggleActivity = (activity: string) => setActivities(activities.includes(activity) ? activities.filter((item) => item !== activity) : [...activities, activity]);
  const addCustomActivity = () => {
    const value = customActivity.trim().replace(/\s+/g, ' ');
    if (!value || value.length > 32 || activities.some((item) => item.toLowerCase() === value.toLowerCase())) return;
    setActivities([...activities, value]); setCustomActivity('');
  };
  const knownActivities = ACTIVITY_OPTIONS.filter((activity) => activities.includes(activity));
  const customActivities = activities.filter((activity) => !ACTIVITY_OPTIONS.includes(activity));
  return <><div className="page-head"><div><div className="eyebrow">CONFIGURACIÓN PERSONAL</div><h1>Editar perfil.</h1><p>Actualiza la información que compartes con tu comunidad.</p></div><button type="button" className="btn btn-outline btn-small" onClick={onCancel}>Cancelar</button></div><section className="card"><div className="row" style={{ marginBottom: 18 }}><div className="avatar" style={{ width: 56, height: 56, fontSize: 16 }}>{profile?.avatar_url ? <Image src={profile.avatar_url} alt="Foto de perfil" width={56} height={56} unoptimized style={{ width: '100%', height: '100%', objectFit: 'cover' }}/> : initials(profile?.full_name)}</div><div className="grow"><strong>{profile?.full_name}</strong><div className="small-note">@{profile?.username}</div></div></div><form className="form-stack" onSubmit={onSave}>
    <div className="field"><label>Foto de perfil</label><input id="avatar-file" className="input" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setAvatarFile(e.target.files?.[0] ?? null)}/><span className="small-note">{avatarFile ? avatarFile.name : 'JPG, PNG o WebP · máximo 8 MB'}</span></div>
    <div className="field"><label>Descripción breve · máximo 90 caracteres</label><input className="input" value={bio} onChange={(e) => setBio(e.target.value)} maxLength={90} placeholder="Tu entrenamiento en una frase"/><span className="small-note">{bio.length}/90</span></div>
    <div className="field"><label>Actividades e intereses</label><p className="small-note">Selecciona etiquetas o agrega una actividad propia.</p>
      <div className="activity-chip-grid">{ACTIVITY_OPTIONS.map((activity) => <button type="button" key={activity} className={`activity-chip ${activities.includes(activity) ? 'selected' : ''}`} aria-pressed={activities.includes(activity)} onClick={() => toggleActivity(activity)}>{activities.includes(activity) ? '✓ ' : '+ '}{activity}</button>)}</div>
      <div className="row" style={{ gap: 8, marginTop: 12 }}><input className="input" value={customActivity} onChange={(e) => setCustomActivity(e.target.value)} maxLength={32} placeholder="Otra actividad…" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustomActivity(); } }}/><button type="button" className="btn btn-soft btn-small" onClick={addCustomActivity} disabled={!customActivity.trim()}>Agregar</button></div>
      {(knownActivities.length > 0 || customActivities.length > 0) && <div className="activity-selected"><span className="small-note">Seleccionadas ({activities.length})</span><div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 7 }}>{[...knownActivities, ...customActivities].map((activity) => <button type="button" key={activity} className="activity-chip selected" onClick={() => toggleActivity(activity)} aria-label={`Quitar ${activity}`}>{activity} ×</button>)}</div></div>}
    </div>
    <div className="settings-grid"><div className="field"><label>Instagram</label><input className="input" value={instagram} onChange={(e) => setInstagram(e.target.value)} placeholder="@usuario o enlace"/></div><div className="field"><label>TikTok</label><input className="input" value={tiktok} onChange={(e) => setTiktok(e.target.value)} placeholder="@usuario o enlace"/></div></div>
    <div className="field"><label>Quién puede ver tu perfil</label><select className="select" value={visibility} onChange={(e) => setVisibility(e.target.value)}><option value="members">Miembros de mis gimnasios</option><option value="private">Solo yo</option><option value="public">Público</option></select></div>
    <div className="field"><label>Contenido que compartes en tu perfil</label><label className="row" style={{ alignItems: 'flex-start', cursor: 'pointer' }}><input type="checkbox" checked={showChallenges} onChange={(e) => setShowChallenges(e.target.checked)} style={{ marginTop: 2 }}/><span><strong style={{ fontSize: 11 }}>Mostrar mis retos</strong><span className="small-note" style={{ display: 'block' }}>Permite que otros socios vean los retos en los que participas.</span></span></label><label className="row" style={{ alignItems: 'flex-start', cursor: 'pointer', marginTop: 9 }}><input type="checkbox" checked={showRankings} onChange={(e) => setShowRankings(e.target.checked)} style={{ marginTop: 2 }}/><span><strong style={{ fontSize: 11 }}>Mostrar mis rankings y marcas</strong><span className="small-note" style={{ display: 'block' }}>Permite mostrar tus marcas verificadas y resultados deportivos.</span></span></label></div>
    <label className="row" style={{ alignItems: 'flex-start', cursor: 'pointer' }}><input type="checkbox" checked={screenOptIn} onChange={(e) => setScreenOptIn(e.target.checked)} style={{ marginTop: 2 }}/><span><strong style={{ fontSize: 11 }}>Autorizar aparición en pantalla del gimnasio</strong><span className="small-note" style={{ display: 'block' }}>Si lo activas, tu foto y un QR podrán aparecer aleatoriamente en la pantalla de tu franja horaria.</span></span></label>
    <button className="btn btn-lime" disabled={busy}>{busy ? 'Guardando…' : 'Guardar perfil'}</button></form></section>
    <style>{`.activity-chip-grid{display:flex;flex-wrap:wrap;gap:7px}.activity-chip{border:1px solid #e4e9dd;background:#fff;color:#58634c;border-radius:999px;padding:8px 11px;font-size:11px;font-weight:700;cursor:pointer}.activity-chip.selected{background:#eef4df;border-color:#cbd9a9;color:#405323}.activity-selected{margin-top:12px;padding:11px;border:1px solid #edf0e8;border-radius:12px;background:#fafbf8}`}</style>
  </>;
}

function GymAdminSection({
  gym,
  inviteCode,
  isAdmin,
  isStaff,
  accessSecret,
  onGenerateAccessSecret,
  generatingAccessSecret,
  gymMembers,
  accessMappings,
  mappingUserId,
  setMappingUserId,
  externalMemberRef,
  setExternalMemberRef,
  onAddAccessMapping,
  onRevokeAccessMapping,
  savingAccessMapping,
  lifts,
  onReviewLift,
  challenges,
  challengeTitle,
  setChallengeTitle,
  challengeDescription,
  setChallengeDescription,
  challengeStart,
  setChallengeStart,
  challengeEnd,
  setChallengeEnd,
  onCreateChallenge,
  busy,
  screenDevices,
  screenDeviceName,
  setScreenDeviceName,
  screenPairingCode,
  screenPairingExpires,
  loadingScreenDevices,
  generatingScreenCode,
  revokingScreenDevice,
  onLoadScreenDevices,
  onGenerateScreenPairingCode,
  onRevokeScreenDevice,
  testAttendanceUserId,
  setTestAttendanceUserId,
  testingAttendance,
  onCreateTestAttendance,
}: GymAdminSectionProps) {
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">PANEL DEL ESTABLECIMIENTO</div>
          <h1>Administración.</h1>
          <p>Gestiona la comunidad de {gym?.name}.</p>
        </div>
        <span className="pill">{isAdmin ? 'Administrador' : 'Personal'}</span>
      </div>

      <div className="grid grid-2">
        <section className="card">
          <div className="card-head">
            <div>
              <h2>Código de invitación</h2>
              <div className="sub">Compártelo con las personas que entrenan aquí.</div>
            </div>
          </div>
          <div style={{ font: '800 29px Manrope', letterSpacing: 3 }}>{inviteCode || '—'}</div>
          <button
            type="button"
            className="btn btn-soft btn-small"
            style={{ marginTop: 13 }}
            onClick={() => void navigator.clipboard.writeText(inviteCode)}
            disabled={!inviteCode}
          >
            Copiar código
          </button>
          <p className="footnote">
            Cada gimnasio tiene su propia comunidad y sus datos quedan aislados de otros establecimientos.
          </p>
        </section>

        <section className="card">
          <div className="card-head">
            <div>
              <h2>Retos publicados</h2>
              <div className="sub">Los desafíos los define el gimnasio.</div>
            </div>
          </div>
          <div className="stat-value">{challenges.length}</div>
          <div className="stat-note">Retos activos o en borrador</div>
        </section>
      </div>

      {isAdmin && (
        <>
          <section className="card" style={{ marginTop: 14 }}>
            <div className="card-head">
              <div>
                <h2>Registro automático de acceso</h2>
                <div className="sub">Clave privada para conectar el lector o torniquete de este gimnasio.</div>
              </div>
              <span className="badge">Integración</span>
            </div>
            <p className="small-note">
              Cada gimnasio tiene una clave independiente. Al generar una nueva, la anterior deja de funcionar. La clave se muestra una sola vez.
            </p>
            <button
              type="button"
              className="btn btn-soft"
              onClick={onGenerateAccessSecret}
              disabled={generatingAccessSecret}
            >
              {generatingAccessSecret ? 'Generando…' : 'Generar / renovar clave'}
            </button>
            {accessSecret && (
              <div className="notice" style={{ marginTop: 12 }}>
                <strong>Guarda esta clave en el sistema de acceso:</strong>
                <div style={{ overflowWrap: 'anywhere', fontFamily: 'monospace', margin: '8px 0' }}>
                  {accessSecret}
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-small"
                  onClick={() => void navigator.clipboard.writeText(accessSecret)}
                >
                  Copiar clave
                </button>
              </div>
            )}
          </section>

          <section className="card" style={{ marginTop: 14 }}>
            <div className="card-head">
              <div>
                <h2>Prueba de asistencia</h2>
                <div className="sub">Genera una entrada de prueba para comprobar “ENTRENANDO AHORA” en la pantalla.</div>
              </div>
              <span className="badge">TEMPORAL</span>
            </div>
            <div className="field">
              <label>Socio activo para la prueba</label>
              <select
                className="select"
                value={testAttendanceUserId}
                onChange={(event) => setTestAttendanceUserId(event.target.value)}
              >
                <option value="">Selecciona un socio</option>
                {gymMembers.map((member) => (
                  <option key={member.user_id} value={member.user_id}>
                    {member.full_name}{member.username ? ` · @${member.username}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="btn btn-lime"
              style={{ marginTop: 10 }}
              disabled={testingAttendance || !testAttendanceUserId}
              onClick={onCreateTestAttendance}
            >
              {testingAttendance ? 'Registrando…' : 'Registrar entrada de prueba'}
            </button>
            <p className="footnote">
              Solo para pruebas. No se permite si el socio ya tiene una sesión abierta. La entrada crea una sesión real de asistencia que permanecerá abierta hasta recibir un evento de salida.
            </p>
          </section>

          <section className="card" style={{ marginTop: 14 }}>
            <div className="card-head">
              <div>
                <h2>Pantallas del gimnasio</h2>
                <div className="sub">Administra las televisiones y sus conexiones.</div>
              </div>
              <span className="badge">DISPLAY</span>
            </div>

            <div className="field">
              <label>Nombre de la pantalla</label>
              <input
                className="input"
                value={screenDeviceName}
                onChange={(event) => setScreenDeviceName(event.target.value)}
                maxLength={80}
                minLength={2}
                placeholder="Ej. Pantalla principal"
              />
            </div>

            <button
              type="button"
              className="btn btn-line"
              disabled={generatingScreenCode || screenDeviceName.trim().length < 2}
              onClick={onGenerateScreenPairingCode}
              style={{ marginTop: 12 }}
            >
              {generatingScreenCode ? 'Generando…' : 'Generar código de conexión'}
            </button>

            {screenPairingCode && (
              <div className="notice" style={{ marginTop: 12 }}>
                <strong>Código para introducir en la televisión</strong>
                <div
                  style={{
                    fontSize: 30,
                    fontWeight: 800,
                    letterSpacing: 5,
                    textAlign: 'center',
                    margin: '12px 0',
                  }}
                >
                  {screenPairingCode}
                </div>
                <p className="small-note">
                  Vence: {new Date(screenPairingExpires).toLocaleString('es-MX')}
                </p>
                <button
                  type="button"
                  className="btn btn-soft btn-small"
                  onClick={() => void navigator.clipboard.writeText(screenPairingCode)}
                >
                  Copiar código
                </button>
              </div>
            )}

            <div className="row" style={{ justifyContent: 'space-between', marginTop: 20 }}>
              <strong>Pantallas registradas</strong>
              <button
                type="button"
                className="btn btn-soft btn-small"
                disabled={loadingScreenDevices}
                onClick={onLoadScreenDevices}
              >
                {loadingScreenDevices ? 'Cargando…' : 'Actualizar'}
              </button>
            </div>

            {screenDevices.length === 0 ? (
              <div className="empty">
                Aún no hay pantallas registradas. Genera un código para conectar la primera.
              </div>
            ) : (
              <div className="stack" style={{ marginTop: 12 }}>
                {screenDevices.map((device) => (
                  <div className="card" key={device.id} style={{ padding: 12 }}>
                    <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                      <div className="grow">
                        <strong>{device.device_name}</strong>
                        <div className="small-note">
                          Última conexión:{' '}
                          {device.last_seen_at
                            ? new Date(device.last_seen_at).toLocaleString('es-MX')
                            : 'Sin conexión registrada'}
                        </div>
                      </div>
                      <span className="badge">
                        {device.status === 'active' ? 'Activa' : 'Revocada'}
                      </span>
                    </div>
                    {device.status === 'active' && (
                      <button
                        type="button"
                        className="btn btn-outline btn-small"
                        style={{ marginTop: 10 }}
                        disabled={revokingScreenDevice === device.id}
                        onClick={() => onRevokeScreenDevice(device.id)}
                      >
                        {revokingScreenDevice === device.id ? 'Revocando…' : 'Revocar acceso'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card" style={{ marginTop: 14 }}>
            <div className="card-head">
              <div>
                <h2>Vincular socios con el control de acceso</h2>
                <div className="sub">Relaciona el identificador del lector con la cuenta del socio.</div>
              </div>
            </div>
            <form className="settings-grid" onSubmit={onAddAccessMapping}>
              <div className="field">
                <label>Socio</label>
                <select
                  className="select"
                  value={mappingUserId}
                  onChange={(event) => setMappingUserId(event.target.value)}
                  required
                >
                  <option value="">Selecciona un socio</option>
                  {gymMembers.map((member) => (
                    <option key={member.user_id} value={member.user_id}>
                      {member.full_name}{member.username ? ` · @${member.username}` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Identificador externo</label>
                <input
                  className="input"
                  value={externalMemberRef}
                  onChange={(event) => setExternalMemberRef(event.target.value)}
                  placeholder="ID de tarjeta, huella o lector"
                  maxLength={120}
                  required
                />
              </div>
              <div className="field" style={{ alignSelf: 'end' }}>
                <button className="btn btn-lime" disabled={savingAccessMapping || !gymMembers.length}>
                  {savingAccessMapping ? 'Guardando…' : 'Vincular socio'}
                </button>
              </div>
            </form>

            {accessMappings.length === 0 ? (
              <div className="empty">Todavía no hay identificadores vinculados.</div>
            ) : (
              <div className="stack" style={{ marginTop: 12 }}>
                {accessMappings.map((mapping) => (
                  <div className="row" key={mapping.id} style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                    <div className="grow">
                      <strong>{mapping.full_name}</strong>
                      <div className="small-note">
                        {mapping.external_member_ref}{mapping.username ? ` · @${mapping.username}` : ''}
                      </div>
                    </div>
                    <span className="badge">{mapping.status === 'active' ? 'Activo' : 'Revocado'}</span>
                    {mapping.status === 'active' && (
                      <button
                        type="button"
                        className="btn btn-outline btn-small"
                        onClick={() => onRevokeAccessMapping(mapping.id)}
                      >
                        Revocar
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {isAdmin && (
        <section className="card" style={{ marginTop: 14 }}>
          <div className="card-head">
            <div>
              <h2>Crear reto</h2>
              <div className="sub">Publica un desafío para los socios del gimnasio.</div>
            </div>
          </div>
          <form className="form-stack" onSubmit={onCreateChallenge}>
            <div className="field">
              <label>Nombre del reto</label>
              <input
                className="input"
                value={challengeTitle}
                onChange={(event) => setChallengeTitle(event.target.value)}
                maxLength={100}
                required
              />
            </div>
            <div className="field">
              <label>Descripción</label>
              <textarea
                className="textarea"
                value={challengeDescription}
                onChange={(event) => setChallengeDescription(event.target.value)}
                maxLength={500}
                required
              />
            </div>
            <div className="settings-grid">
              <div className="field">
                <label>Fecha de inicio</label>
                <input className="input" type="date" value={challengeStart} onChange={(event) => setChallengeStart(event.target.value)} required />
              </div>
              <div className="field">
                <label>Fecha de finalización</label>
                <input className="input" type="date" value={challengeEnd} onChange={(event) => setChallengeEnd(event.target.value)} min={challengeStart} required />
              </div>
            </div>
            <button className="btn btn-lime" disabled={busy}>
              {busy ? 'Publicando…' : 'Publicar reto'}
            </button>
          </form>
        </section>
      )}

      {isStaff && lifts.length > 0 && (
        <section className="card" style={{ marginTop: 14 }}>
          <div className="card-head">
            <div>
              <h2>Levantamientos pendientes</h2>
              <div className="sub">Revisa el video y valida las marcas antes de incorporarlas al ranking.</div>
            </div>
            <span className="badge">{lifts.length} pendientes</span>
          </div>
          <div className="stack">
            {lifts.map((lift) => (
              <div className="card" key={lift.id} style={{ padding: 12 }}>
                <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <div className="grow">
                    <div className="rank-name">{lift.profile?.full_name ?? 'Socio'}</div>
                    <div className="rank-category">
                      {lift.exercise} · {lift.category} · {lift.weight_kg} kg · {niceDate(lift.submitted_at)}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 8 }}>
                    <button type="button" className="btn btn-lime btn-small" onClick={() => onReviewLift(lift.id, 'approved')}>
                      Aprobar
                    </button>
                    <button type="button" className="btn btn-outline btn-small" onClick={() => onReviewLift(lift.id, 'rejected')}>
                      Rechazar
                    </button>
                  </div>
                </div>
                {lift.video_url && (
                  <video
                    className="post-video"
                    style={{ marginTop: 10, maxHeight: 300, borderRadius: 10 }}
                    src={lift.video_url}
                    controls
                    playsInline
                    preload="metadata"
                  />
                )}
              </div>
            ))}
          </div>
          <p className="footnote">
            Antes de aprobar, reproduce el video y revisa el recorrido y la técnica de acuerdo con las reglas del ejercicio.
          </p>
        </section>
      )}
    </>
  );
}
