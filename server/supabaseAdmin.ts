import {createClient, type SupabaseClient, type User} from '@supabase/supabase-js';

let cachedAdmin: SupabaseClient | null = null;
let cachedPublic: SupabaseClient | null = null;

export type SupabaseRole = 'super_admin' | 'teacher_admin' | 'assistant' | 'guardian';

export interface SupabaseProfile {
  user_id: string;
  display_name: string;
  phone: string | null;
  role: SupabaseRole;
  status: 'active' | 'suspended';
}

export interface SupabaseAuthContext {
  user: User;
  profile: SupabaseProfile;
  teacherId: string | null;
  memberRole: 'teacher_admin' | 'assistant' | null;
  permissions: Record<string, boolean>;
}

const ALL_PERMISSIONS = [
  'attendance_scan', 'attendance_edit', 'students_manage', 'groups_manage',
  'finance_collect', 'finance_expenses', 'finance_daily_close', 'finance_profit_reports',
  'exams_manage', 'homework_manage', 'whatsapp_prepare', 'portal_invites',
] as const;

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.VITE_SUPABASE_URL &&
      process.env.VITE_SUPABASE_ANON_KEY &&
      process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
}

/** SQLite is deliberately preferred by tests and local isolated runs. */
export function useSupabaseAuth(): boolean {
  return isSupabaseConfigured() && !process.env.FASLAWY_DB_PATH;
}

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedAdmin) {
    cachedAdmin = createClient(
      process.env.VITE_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      {auth: {autoRefreshToken: false, persistSession: false}},
    );
  }
  return cachedAdmin;
}

/** Request-safe anonymous client. It never contains the service-role key. */
export function getSupabasePublic(): SupabaseClient | null {
  if (!process.env.VITE_SUPABASE_URL || !process.env.VITE_SUPABASE_ANON_KEY) return null;
  if (!cachedPublic) {
    cachedPublic = createClient(
      process.env.VITE_SUPABASE_URL,
      process.env.VITE_SUPABASE_ANON_KEY,
      {auth: {autoRefreshToken: false, persistSession: false}},
    );
  }
  return cachedPublic;
}

/** Creates a per-request public client so Authorization headers cannot leak between requests. */
export function getSupabaseRequestClient(accessToken: string): SupabaseClient | null {
  if (!process.env.VITE_SUPABASE_URL || !process.env.VITE_SUPABASE_ANON_KEY) return null;
  return createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, {
    auth: {autoRefreshToken: false, persistSession: false},
    global: {headers: {Authorization: `Bearer ${accessToken}`}},
  });
}

export async function getSupabaseAuthContext(accessToken: string): Promise<SupabaseAuthContext | null> {
  const client = getSupabaseRequestClient(accessToken);
  if (!client) return null;
  const {data: userData, error: userError} = await client.auth.getUser(accessToken);
  if (userError || !userData.user) return null;

  const {data: profile, error: profileError} = await client
    .from('profiles')
    .select('user_id, display_name, phone, role, status')
    .eq('user_id', userData.user.id)
    .maybeSingle();
  if (profileError || !profile) return null;

  const typedProfile = profile as SupabaseProfile;
  const permissions: Record<string, boolean> = {};
  let teacherId: string | null = null;
  let memberRole: 'teacher_admin' | 'assistant' | null = null;

  if (typedProfile.role === 'teacher_admin' || typedProfile.role === 'assistant') {
    const {data: member} = await client
      .from('tenant_members')
      .select('id, teacher_id, role, status, teachers!inner(status)')
      .eq('user_id', typedProfile.user_id)
      .eq('status', 'active')
      .maybeSingle();
    const teacher = member?.teachers as {status?: string} | {status?: string}[] | undefined;
    const teacherStatus = Array.isArray(teacher) ? teacher[0]?.status : teacher?.status;
    if (!member || teacherStatus !== 'active') return {user: userData.user, profile: typedProfile, teacherId: null, memberRole: null, permissions};
    teacherId = member.teacher_id as string;
    memberRole = member.role as 'teacher_admin' | 'assistant';
    if (memberRole === 'teacher_admin') {
      for (const permission of ALL_PERMISSIONS) permissions[permission] = true;
    } else {
      const {data: rows} = await client
        .from('assistant_permissions')
        .select('permission_key, enabled')
        .eq('member_id', member.id);
      for (const row of rows ?? []) permissions[row.permission_key] = Boolean(row.enabled);
    }
  }

  return {user: userData.user, profile: typedProfile, teacherId, memberRole, permissions};
}

export async function createSupabaseUserProfile(input: {
  email: string;
  password: string;
  displayName: string;
  phone?: string | null;
  role: SupabaseRole;
}): Promise<{userId: string; email: string; displayName: string}> {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error('SUPABASE_NOT_CONFIGURED');
  const {data, error} = await admin.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
    user_metadata: {display_name: input.displayName, phone: input.phone ?? null},
  });
  if (error || !data.user) throw new Error(error?.message || 'AUTH_USER_CREATE_FAILED');
  try {
    const {error: profileError} = await admin.from('profiles').insert({
      user_id: data.user.id,
      display_name: input.displayName,
      phone: input.phone ?? null,
      role: input.role,
      status: 'active',
    });
    if (profileError) throw new Error(profileError.message);
  } catch (error) {
    await admin.auth.admin.deleteUser(data.user.id);
    throw error;
  }
  return {userId: data.user.id, email: data.user.email ?? input.email, displayName: input.displayName};
}

export async function signInSupabaseUser(email: string, password: string) {
  const client = getSupabasePublic();
  if (!client) throw new Error('SUPABASE_NOT_CONFIGURED');
  return client.auth.signInWithPassword({email, password});
}
