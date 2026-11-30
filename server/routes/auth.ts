import crypto from 'node:crypto';
import {Router} from 'express';
import {
  ALL_ASSISTANT_PERMISSIONS,
  authenticateRequest,
  checkRateLimit,
  clearSessionCookie,
  hashOpaqueToken,
  hashPassword,
  isValidEmail,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
} from '../auth.ts';
import {getDb, writeAuditLog} from '../db.ts';
import {
  createSupabaseUserProfile,
  getSupabaseAdmin,
  getSupabaseRequestClient,
  getSupabaseAuthContext,
  isSupabaseConfigured,
  signInSupabaseUser,
  useSupabaseAuth,
} from '../supabaseAdmin.ts';

export const authRouter = Router();

authRouter.get('/setup-status', async (_req, res) => {
  if (useSupabaseAuth()) {
    const admin = getSupabaseAdmin()!;
    const {count, error} = await admin.from('profiles').select('user_id', {count: 'exact', head: true}).eq('role', 'super_admin');
    if (error) {
      res.status(500).json({error: 'SETUP_STATUS_FAILED', message: 'تعذر التحقق من حالة إعداد حساب المالك.'});
      return;
    }
    res.json({needsOwnerSetup: (count ?? 0) === 0, supabaseConfigured: true});
    return;
  }
  const db = getDb();
  const row = db
    .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'super_admin'")
    .get() as {cnt: number};
  res.json({
    needsOwnerSetup: row.cnt === 0,
    supabaseConfigured: isSupabaseConfigured(),
  });
});

authRouter.post('/setup-owner', async (req, res) => {
  const clientIp = req.ip || 'unknown';
  if (!checkRateLimit(`setup:${clientIp}`, 10, 60_000)) {
    res.status(429).json({
      error: 'RATE_LIMITED',
      message: 'محاولات كثيرة؛ يرجى الانتظار دقيقة.',
    });
    return;
  }
  const {email, password, displayName, phone} = req.body ?? {};
  if (
    !isValidEmail(email) ||
    typeof password !== 'string' ||
    password.length < 8 ||
    typeof displayName !== 'string' ||
    displayName.trim().length < 2
  ) {
    res.status(400).json({
      error: 'INVALID_INPUT',
      message: 'يرجى إدخال اسم صحيح وبريد إلكتروني وكلمة مرور لا تقل عن 8 أحرف.',
    });
    return;
  }

  if (useSupabaseAuth()) {
    const admin = getSupabaseAdmin()!;
    const {count, error: countError} = await admin.from('profiles').select('user_id', {count: 'exact', head: true}).eq('role', 'super_admin');
    if (countError) {
      res.status(500).json({error: 'SETUP_FAILED', message: 'تعذر إنشاء حساب المالك.'});
      return;
    }
    if ((count ?? 0) > 0) {
      res.status(409).json({error: 'OWNER_ALREADY_EXISTS', message: 'تم إعداد حساب مالك المنصة مسبقًا.'});
      return;
    }
    try {
      const owner = await createSupabaseUserProfile({email: email.trim().toLowerCase(), password, displayName: displayName.trim(), phone: phone || null, role: 'super_admin'});
      const {data: session, error: signInError} = await signInSupabaseUser(owner.email, password);
      if (signInError || !session.session) throw new Error('AUTH_SIGN_IN_FAILED');
      setSessionCookie(res, session.session.access_token);
      res.status(201).json({token: session.session.access_token, user: {
        userId: owner.userId, email: owner.email, displayName: owner.displayName, role: 'super_admin',
        teacherId: null, memberRole: null, permissions: {}, supportSession: null,
      }});
    } catch {
      res.status(500).json({error: 'SETUP_FAILED', message: 'تعذر إنشاء حساب المالك.'});
    }
    return;
  }

  const db = getDb();
  try {
    const ownerUser = db.transaction(() => {
      const existing = db
        .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'super_admin'")
        .get() as {cnt: number};
      if (existing.cnt > 0) {
        throw new Error('OWNER_ALREADY_EXISTS');
      }

      const id = crypto.randomUUID();
      db.prepare(
        `INSERT INTO users (id, email, password_hash, display_name, phone, role, status)
         VALUES (?, ?, ?, ?, ?, 'super_admin', 'active')`,
      ).run(id, email.trim().toLowerCase(), hashPassword(password), displayName.trim(), phone || null);

      writeAuditLog(db, {
        actorId: id,
        actorRole: 'super_admin',
        action: 'owner_bootstrap',
        entity: 'users',
        entityId: id,
      });

      return {id, email: email.trim().toLowerCase(), displayName: displayName.trim()};
    })();

    const token = signSessionToken({
      uid: ownerUser.id,
      role: 'super_admin',
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });
    setSessionCookie(res, token);
    res.status(201).json({
      token,
      user: {
        userId: ownerUser.id,
        email: ownerUser.email,
        displayName: ownerUser.displayName,
        role: 'super_admin',
        teacherId: null,
        memberRole: null,
        permissions: {},
        supportSession: null,
      },
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'OWNER_ALREADY_EXISTS') {
      res.status(409).json({
        error: 'OWNER_ALREADY_EXISTS',
        message: 'تم إعداد حساب مالك المنصة مسبقًا.',
      });
      return;
    }
    res.status(500).json({error: 'SETUP_FAILED', message: 'تعذر إنشاء حساب المالك.'});
  }
});

authRouter.post('/login', async (req, res) => {
  const clientIp = req.ip || 'unknown';
  if (!checkRateLimit(`login:${clientIp}`, 20, 60_000)) {
    res.status(429).json({
      error: 'RATE_LIMITED',
      message: 'محاولات دخول كثيرة؛ يرجى الانتظار دقيقة ثم المحاولة مجددًا.',
    });
    return;
  }

  const {email, password} = req.body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    res.status(400).json({
      error: 'MISSING_CREDENTIALS',
      message: 'يرجى إدخال البريد الإلكتروني وكلمة المرور.',
    });
    return;
  }

  if (useSupabaseAuth()) {
    try {
      const {data, error} = await signInSupabaseUser(email.trim().toLowerCase(), password);
      if (error || !data.session || !data.user) {
        res.status(401).json({error: 'INVALID_CREDENTIALS', message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.'});
        return;
      }
      const context = await getSupabaseAuthContext(data.session.access_token);
      if (!context) {
        res.status(403).json({error: 'ACCOUNT_SUSPENDED', message: 'الحساب موقوف حاليًا.'});
        return;
      }
      if (context.profile.status !== 'active') {
        res.status(403).json({error: 'ACCOUNT_SUSPENDED', message: 'تم تعليق هذا الحساب إداريًا. يرجى التواصل مع الإدارة.'});
        return;
      }
      if ((context.profile.role === 'teacher_admin' || context.profile.role === 'assistant') && !context.teacherId) {
        res.status(403).json({error: 'TEACHER_SUSPENDED', message: 'حساب المعلم أو السنتر موقوف حاليًا. تواصل مع مالك المنصة.'});
        return;
      }
      setSessionCookie(res, data.session.access_token);
      res.json({token: data.session.access_token, user: {
        userId: context.profile.user_id, email: data.user.email ?? email.trim().toLowerCase(),
        displayName: context.profile.display_name, role: context.profile.role, teacherId: context.teacherId,
        memberRole: context.memberRole, permissions: context.permissions, supportSession: null,
      }});
    } catch {
      res.status(401).json({error: 'INVALID_CREDENTIALS', message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.'});
    }
    return;
  }

  const db = getDb();
  const user = db
    .prepare('SELECT id, email, password_hash, display_name, role, status FROM users WHERE email = ?')
    .get(email.trim().toLowerCase()) as
    | {
        id: string;
        email: string;
        password_hash: string;
        display_name: string;
        role: 'super_admin' | 'teacher_admin' | 'assistant' | 'guardian';
        status: string;
      }
    | undefined;

  if (!user || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({
      error: 'INVALID_CREDENTIALS',
      message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    });
    return;
  }

  if (user.status !== 'active') {
    res.status(403).json({
      error: 'ACCOUNT_SUSPENDED',
      message: 'تم تعليق هذا الحساب إداريًا. يرجى التواصل مع الإدارة.',
    });
    return;
  }

  let teacherId: string | null = null;
  let memberRole: 'teacher_admin' | 'assistant' | null = null;
  const permissions: Record<string, boolean> = {};

  if (user.role === 'teacher_admin' || user.role === 'assistant') {
    const member = db
      .prepare(
        `SELECT tm.id, tm.teacher_id, tm.role, tm.status, t.status AS teacher_status
         FROM tenant_members tm
         JOIN teachers t ON t.id = tm.teacher_id
         WHERE tm.user_id = ? AND tm.status = 'active'`,
      )
      .get(user.id) as
      | {id: string; teacher_id: string; role: 'teacher_admin' | 'assistant'; status: string; teacher_status: string}
      | undefined;

    if (!member || member.teacher_status !== 'active') {
      res.status(403).json({
        error: 'TEACHER_SUSPENDED',
        message: 'حساب المعلم أو السنتر موقوف حاليًا. تواصل مع مالك المنصة.',
      });
      return;
    }

    teacherId = member.teacher_id;
    memberRole = member.role;
    if (member.role === 'teacher_admin') {
      for (const p of ALL_ASSISTANT_PERMISSIONS) permissions[p] = true;
    } else {
      const rows = db
        .prepare('SELECT permission_key, enabled FROM assistant_permissions WHERE member_id = ?')
        .all(member.id) as {permission_key: string; enabled: number}[];
      for (const r of rows) permissions[r.permission_key] = r.enabled === 1;
    }
  }

  const token = signSessionToken({
    uid: user.id,
    role: user.role,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  });
  setSessionCookie(res, token);

  res.json({
    token,
    user: {
      userId: user.id,
      email: user.email,
      displayName: user.display_name,
      role: user.role,
      teacherId,
      memberRole,
      permissions,
      supportSession: null,
    },
  });
});

// Redeem a one-time Guardian/Student portal invite code safely
authRouter.post('/redeem-invite', async (req, res) => {
  const clientIp = req.ip || 'unknown';
  if (!checkRateLimit(`invite:${clientIp}`, 15, 60_000)) {
    res.status(429).json({
      error: 'RATE_LIMITED',
      message: 'محاولات كثيرة؛ يرجى الانتظار دقيقة.',
    });
    return;
  }

  const {inviteCode, email, password, displayName, phone} = req.body ?? {};
  if (
    typeof inviteCode !== 'string' ||
    !inviteCode.trim() ||
    !isValidEmail(email) ||
    typeof password !== 'string' ||
    password.length < 8
  ) {
    res.status(400).json({
      error: 'INVALID_INPUT',
      message: 'يرجى إدخال رمز الدعوة والبريد الإلكتروني وكلمة مرور (8 أحرف على الأقل).',
    });
    return;
  }

  const codeHash = hashOpaqueToken(inviteCode.trim().toUpperCase());

  if (useSupabaseAuth()) {
    const normEmail = email.trim().toLowerCase();
    try {
      const admin = getSupabaseAdmin()!;
      const existing = await admin.from('profiles').select('user_id,display_name,role').eq('user_id', (await admin.auth.admin.listUsers({page: 1, perPage: 1000})).data.users.find((u) => u.email?.toLowerCase() === normEmail)?.id ?? '').maybeSingle();
      let userId: string;
      let display = displayName?.trim();
      if (existing.data) {
        if (existing.data.role !== 'guardian') throw new Error('EMAIL_BELONGS_TO_OTHER_ROLE');
        const signed = await signInSupabaseUser(normEmail, password);
        if (signed.error || !signed.data.session) throw new Error('INVALID_EXISTING_PASSWORD');
        userId = existing.data.user_id; display = existing.data.display_name;
        const c = getSupabaseRequestClient(signed.data.session.access_token)!;
        const redeemed = await c.rpc('redeem_portal_invite_atomic', {p_invite_code_hash: codeHash, p_guardian_user_id:userId, p_display_name:display, p_phone:phone||null});
        if (redeemed.error) throw new Error(redeemed.error.message);
        setSessionCookie(res, signed.data.session.access_token);
        return res.status(201).json({token:signed.data.session.access_token,user:{userId,email:normEmail,displayName:display,role:'guardian',teacherId:null,memberRole:null,permissions:{},supportSession:null}});
      }
      if (typeof displayName !== 'string' || displayName.trim().length < 2) throw new Error('NAME_REQUIRED');
      const created = await admin.auth.admin.createUser({email:normEmail,password,email_confirm:true,user_metadata:{display_name:displayName.trim(),phone:phone||null}});
      if (created.error || !created.data.user) throw new Error(created.error?.message || 'AUTH_USER_CREATE_FAILED');
      userId=created.data.user.id; display=displayName.trim();
      const signed = await signInSupabaseUser(normEmail,password);
      if (signed.error || !signed.data.session) { await admin.auth.admin.deleteUser(userId); throw new Error('AUTH_SIGN_IN_FAILED'); }
      const c = getSupabaseRequestClient(signed.data.session.access_token)!;
      const redeemed = await c.rpc('redeem_portal_invite_atomic', {p_invite_code_hash:codeHash,p_guardian_user_id:userId,p_display_name:display,p_phone:phone||null});
      if (redeemed.error) { await admin.auth.admin.deleteUser(userId); throw new Error(redeemed.error.message); }
      setSessionCookie(res,signed.data.session.access_token);
      return res.status(201).json({token:signed.data.session.access_token,user:{userId,email:normEmail,displayName:display,role:'guardian',teacherId:null,memberRole:null,permissions:{},supportSession:null}});
    } catch (err) {
      const code = err instanceof Error ? err.message : 'UNKNOWN';
      if (code.includes('INVITE_INVALID') || code.includes('INVITE_EXPIRED')) return res.status(400).json({error:code.includes('EXPIRED')?'INVITE_EXPIRED':'INVITE_INVALID',message:'رمز الدعوة غير صالح أو منتهي الصلاحية.'});
      if (code === 'NAME_REQUIRED') return res.status(400).json({error:code,message:'يرجى إدخال اسم ولي الأمر/الطالب.'});
      if (code === 'INVALID_EXISTING_PASSWORD') return res.status(401).json({error:code,message:'هذا البريد مسجل مسبقًا كولي أمر، لكن كلمة المرور غير صحيحة.'});
      if (code === 'EMAIL_BELONGS_TO_OTHER_ROLE') return res.status(409).json({error:code,message:'هذا البريد مستخدم في نوع حساب آخر.'});
      return res.status(500).json({error:'REDEEM_FAILED',message:'تعذر تفعيل الدعوة.'});
    }
  }

  const db = getDb();
  try {
    const result = db.transaction(() => {
      const invite = db
        .prepare(
          `SELECT id, teacher_id, student_id, expires_at, redeemed_at, revoked_at
           FROM portal_invites WHERE invite_code_hash = ?`,
        )
        .get(codeHash) as
        | {
            id: string;
            teacher_id: string;
            student_id: string;
            expires_at: string;
            redeemed_at: string | null;
            revoked_at: string | null;
          }
        | undefined;

      if (!invite || invite.revoked_at || invite.redeemed_at) {
        throw new Error('INVITE_INVALID');
      }
      if (new Date(invite.expires_at).getTime() < Date.now()) {
        throw new Error('INVITE_EXPIRED');
      }

      const normEmail = email.trim().toLowerCase();
      const existingUser = db
        .prepare('SELECT id, password_hash, display_name, role, status FROM users WHERE email = ?')
        .get(normEmail) as
        | {id: string; password_hash: string; display_name: string; role: string; status: string}
        | undefined;

      let guardianUserId: string;
      let guardianName: string;

      if (existingUser) {
        if (existingUser.role !== 'guardian') {
          throw new Error('EMAIL_BELONGS_TO_OTHER_ROLE');
        }
        if (!verifyPassword(password, existingUser.password_hash)) {
          throw new Error('INVALID_EXISTING_PASSWORD');
        }
        guardianUserId = existingUser.id;
        guardianName = existingUser.display_name;
      } else {
        if (typeof displayName !== 'string' || displayName.trim().length < 2) {
          throw new Error('NAME_REQUIRED');
        }
        guardianUserId = crypto.randomUUID();
        guardianName = displayName.trim();
        db.prepare(
          `INSERT INTO users (id, email, password_hash, display_name, phone, role, status)
           VALUES (?, ?, ?, ?, ?, 'guardian', 'active')`,
        ).run(guardianUserId, normEmail, hashPassword(password), guardianName, phone || null);
      }

      db.prepare(
        `INSERT INTO guardian_links (id, guardian_user_id, teacher_id, student_id, status)
         VALUES (?, ?, ?, ?, 'active')
         ON CONFLICT (guardian_user_id, student_id)
         DO UPDATE SET status = 'active', revoked_at = NULL`,
      ).run(crypto.randomUUID(), guardianUserId, invite.teacher_id, invite.student_id);

      db.prepare(
        `UPDATE portal_invites SET redeemed_at = datetime('now'), redeemed_by = ? WHERE id = ?`,
      ).run(guardianUserId, invite.id);

      writeAuditLog(db, {
        actorId: guardianUserId,
        actorRole: 'guardian',
        tenantId: invite.teacher_id,
        action: 'portal_invite_redeem',
        entity: 'guardian_links',
        entityId: invite.student_id,
      });

      return {userId: guardianUserId, email: normEmail, displayName: guardianName};
    })();

    const token = signSessionToken({
      uid: result.userId,
      role: 'guardian',
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });
    setSessionCookie(res, token);

    res.status(201).json({
      token,
      user: {
        userId: result.userId,
        email: result.email,
        displayName: result.displayName,
        role: 'guardian',
        teacherId: null,
        memberRole: null,
        permissions: {},
        supportSession: null,
      },
    });
  } catch (err) {
    const code = err instanceof Error ? err.message : 'UNKNOWN';
    if (code === 'INVITE_INVALID' || code === 'INVITE_EXPIRED') {
      res.status(400).json({error: code, message: 'رمز الدعوة غير صالح أو منتهي الصلاحية.'});
      return;
    }
    if (code === 'NAME_REQUIRED') {
      res.status(400).json({error: code, message: 'يرجى إدخال اسم ولي الأمر/الطالب.'});
      return;
    }
    if (code === 'INVALID_EXISTING_PASSWORD') {
      res.status(401).json({
        error: code,
        message: 'هذا البريد مسجل مسبقًا كولي أمر، لكن كلمة المرور غير صحيحة.',
      });
      return;
    }
    if (code === 'EMAIL_BELONGS_TO_OTHER_ROLE') {
      res.status(409).json({error: code, message: 'هذا البريد مستخدم في نوع حساب آخر.'});
      return;
    }
    res.status(500).json({error: 'REDEEM_FAILED', message: 'تعذر تفعيل الدعوة.'});
  }
});

authRouter.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ok: true});
});

authRouter.get('/me', authenticateRequest, (req, res) => {
  res.json({user: req.auth});
});
