import {Router} from 'express';
import {authenticateRequest, requireRole} from '../auth.ts';
import {getDb} from '../db.ts';
import {getSupabaseRequestClient, useSupabaseAuth} from '../supabaseAdmin.ts';

export const portalRouter = Router();

function tokenOf(req: import('express').Request) {
  const h=req.headers.authorization;
  if(h?.startsWith('Bearer ')) return h.slice(7).trim();
  const c=req.headers.cookie?.split(';').map((x)=>x.trim()).find((x)=>x.startsWith('faslawy_session='));
  return c ? decodeURIComponent(c.slice('faslawy_session='.length)) : null;
}
function fail(res: import('express').Response,error:string,message:string,status=500){return res.status(status).json({error,message});}
const supabasePortalRouter=Router();
supabasePortalRouter.get('/children', async (req, res) => {
  const c = tokenOf(req) ? getSupabaseRequestClient(tokenOf(req)!) : null;
  if (!c) return fail(res, 'SUPABASE_NOT_CONFIGURED', 'قاعدة البيانات غير مهيأة.');
  if (req.auth!.role === 'student') {
    const q = await c.from('students').select('id,name,numeric_code,grade,status,teachers(center_name,subject)').eq('user_id', req.auth!.userId).eq('account_status', 'active').limit(1);
    if (q.error) return fail(res, 'DATABASE_ERROR', 'تعذر قراءة حساب الطالب.');
    return res.json({children: (q.data ?? []).map((x: any) => ({...x, center_name: Array.isArray(x.teachers) ? x.teachers[0]?.center_name : x.teachers?.center_name, subject: Array.isArray(x.teachers) ? x.teachers[0]?.subject : x.teachers?.subject}))});
  }
  const q = await c.from('guardian_links').select('students(id,name,numeric_code,grade,status), teachers(center_name,subject)').eq('guardian_user_id', req.auth!.userId).eq('status', 'active').limit(100);
  if (q.error) return fail(res, 'DATABASE_ERROR', 'تعذر قراءة أبناء ولي الأمر.');
  res.json({children: (q.data ?? []).map((x: any) => { const s = Array.isArray(x.students) ? x.students[0] : x.students, t = Array.isArray(x.teachers) ? x.teachers[0] : x.teachers; return {...s, center_name: t?.center_name, subject: t?.subject}; })});
});
supabasePortalRouter.get('/student/:studentId',async(req,res)=>{
  const c=tokenOf(req)?getSupabaseRequestClient(tokenOf(req)!):null; if(!c)return fail(res,'SUPABASE_NOT_CONFIGURED','قاعدة البيانات غير مهيأة.');
  const link = req.auth!.role === 'student'
    ? await c.from('students').select('teacher_id, id,name,numeric_code,grade,status,user_id,student_qr_tokens!left(token_value,is_active),teachers(center_name,subject)').eq('user_id', req.auth!.userId).eq('id', req.params.studentId).maybeSingle()
    : await c.from('guardian_links').select('teacher_id,students(id,name,numeric_code,grade,status,student_qr_tokens!left(token_value,is_active)),teachers(center_name,subject)').eq('guardian_user_id', req.auth!.userId).eq('student_id', req.params.studentId).eq('status', 'active').maybeSingle();
  if (link.error) return fail(res, 'DATABASE_ERROR', 'تعذر قراءة بيانات الطالب.'); if (!link.data) return fail(res, 'FORBIDDEN', 'لا تملك صلاحية الاطلاع على بيانات هذا الطالب.', 403);
  const row:any=link.data,s=req.auth!.role === 'student' ? row : (Array.isArray(row.students) ? row.students[0] : row.students),t=Array.isArray(row.teachers)?row.teachers[0]:row.teachers,tid=row.teacher_id,sid=req.params.studentId;
  const [groups,attendance,exams,charges,payments]=await Promise.all([
    c.from('group_students').select('groups(id,name,subject)').eq('teacher_id',tid).eq('student_id',sid).is('effective_to',null).limit(100),
    c.from('attendance').select('status,method,server_recorded_at,group_sessions(session_date,start_time,status,groups(name))').eq('teacher_id',tid).eq('student_id',sid).order('server_recorded_at',{ascending:false}).limit(30),
    c.from('exam_scores').select('score,note,exams(title,exam_type,exam_date,max_score)').eq('teacher_id',tid).eq('student_id',sid).order('updated_at',{ascending:false}).limit(20),
    c.from('student_charges').select('id,title,charge_type,amount,discount_amount,due_date,status').eq('teacher_id',tid).eq('student_id',sid).neq('status','void').order('due_date',{ascending:false}).limit(100),
    c.from('payments').select('id,amount,payment_method,paid_at,is_reversal,notes').eq('teacher_id',tid).eq('student_id',sid).order('paid_at',{ascending:false}).limit(100),
  ]);
  const first=[groups,attendance,exams,charges,payments].find((x)=>x.error); if(first)return fail(res,'DATABASE_ERROR','تعذر قراءة بيانات بوابة الطالب.');
  const logs=(attendance.data??[]).filter((x:any)=>{const gs=Array.isArray(x.group_sessions)?x.group_sessions[0]:x.group_sessions;return gs?.status!=='cancelled';}).map((x:any)=>{const gs=Array.isArray(x.group_sessions)?x.group_sessions[0]:x.group_sessions,g=Array.isArray(gs?.groups)?gs.groups[0]:gs?.groups;return {...x,session_date:gs?.session_date,start_time:gs?.start_time,group_name:g?.name};});
  const scores=(exams.data??[]).map((x:any)=>{const e=Array.isArray(x.exams)?x.exams[0]:x.exams;return {...e,score:x.score,note:x.note};});
  const total=logs.length, attended=logs.filter((x:any)=>x.status==='present'||x.status==='late').length;
  const totalCharges=(charges.data??[]).reduce((n:any,x:any)=>n+Number(x.amount)-Number(x.discount_amount),0), totalPaid=(payments.data??[]).reduce((n:any,x:any)=>n+Number(x.amount),0);
  const qr=Array.isArray(s.student_qr_tokens)?s.student_qr_tokens.find((x:any)=>x.is_active)?.token_value:null;
  res.json({student:{...s,center_name:t?.center_name,subject:t?.subject,qr_token:qr,groups:(groups.data??[]).map((x:any)=>Array.isArray(x.groups)?x.groups[0]:x.groups)},summary:{attendanceRate:total?Math.round(attended/total*100):null,attendedSessions:attended,totalSessions:total,balanceDueEgp:Math.max(0,totalCharges-totalPaid),latestExam:scores[0]??null},attendanceLogs:logs,examScores:scores,charges:(charges.data??[]).map((x:any)=>({...x,amount_egp:Number(x.amount)-Number(x.discount_amount)})),payments:(payments.data??[]).map((x:any)=>({...x,amount_egp:Number(x.amount)}))});
});

portalRouter.use(authenticateRequest, requireRole('guardian', 'student'));
portalRouter.use((req,res,next)=>useSupabaseAuth()?supabasePortalRouter(req,res,next):next());

portalRouter.get('/children', (req, res) => {
  const db = getDb();
  const children = db.prepare(`SELECT s.id, s.name, s.numeric_code, s.grade, s.status, t.center_name, t.subject FROM guardian_links gl JOIN students s ON s.id = gl.student_id JOIN teachers t ON t.id = gl.teacher_id WHERE gl.guardian_user_id = ? AND gl.status = 'active'`).all(req.auth!.userId);
  res.json({children});
});
portalRouter.get('/student/:studentId', (req, res) => {
  const {studentId} = req.params; const db = getDb();
  const link = db.prepare(`SELECT gl.teacher_id, s.id, s.name, s.numeric_code, s.grade, s.status, t.center_name, t.subject, qr.token_value AS qr_token FROM guardian_links gl JOIN students s ON s.id = gl.student_id JOIN teachers t ON t.id = gl.teacher_id LEFT JOIN student_qr_tokens qr ON qr.student_id = s.id AND qr.is_active = 1 WHERE gl.guardian_user_id = ? AND gl.student_id = ? AND gl.status = 'active'`).get(req.auth!.userId, studentId) as Record<string, unknown> | undefined;
  if (!link) return res.status(403).json({error:'FORBIDDEN',message:'لا تملك صلاحية الاطلاع على بيانات هذا الطالب.'});
  const teacherId=String(link.teacher_id);
  const groups=db.prepare(`SELECT g.id,g.name,g.subject FROM group_students gs JOIN groups g ON g.id=gs.group_id WHERE gs.teacher_id=? AND gs.student_id=? AND gs.effective_to IS NULL`).all(teacherId,studentId);
  const attendanceLogs=db.prepare(`SELECT a.status,a.method,a.server_recorded_at,gs.session_date,gs.start_time,g.name AS group_name FROM attendance a JOIN group_sessions gs ON gs.id=a.session_id JOIN groups g ON g.id=gs.group_id WHERE a.teacher_id=? AND a.student_id=? AND gs.status<>'cancelled' ORDER BY gs.session_date DESC,gs.start_time DESC LIMIT 30`).all(teacherId,studentId) as Array<{status:string}>;
  const totalSessions=attendanceLogs.length,attendedSessions=attendanceLogs.filter((a)=>a.status==='present'||a.status==='late').length;
  const examScores=db.prepare(`SELECT e.title,e.exam_type,e.exam_date,e.max_score,es.score,es.note FROM exam_scores es JOIN exams e ON e.id=es.exam_id WHERE es.teacher_id=? AND es.student_id=? ORDER BY e.exam_date DESC LIMIT 20`).all(teacherId,studentId);
  const charges=db.prepare(`SELECT id,title,charge_type,amount_piastres,discount_piastres,due_date,status FROM student_charges WHERE teacher_id=? AND student_id=? AND status<>'void' ORDER BY due_date DESC`).all(teacherId,studentId) as Array<Record<string,unknown>>;
  const payments=db.prepare(`SELECT id,amount_piastres,payment_method,paid_at,is_reversal,notes FROM payments WHERE teacher_id=? AND student_id=? ORDER BY paid_at DESC`).all(teacherId,studentId) as Array<Record<string,unknown>>;
  const balanceDueEgp=Math.max(0,charges.reduce((n,c)=>n+Number(c.amount_piastres)-Number(c.discount_piastres),0)-payments.reduce((n,p)=>n+Number(p.amount_piastres),0))/100;
  res.json({student:{id:link.id,name:link.name,numeric_code:link.numeric_code,grade:link.grade,status:link.status,center_name:link.center_name,subject:link.subject,qr_token:link.qr_token,groups},summary:{attendanceRate:totalSessions?Math.round(attendedSessions/totalSessions*100):null,attendedSessions,totalSessions,balanceDueEgp,latestExam:(examScores as any[])[0]??null},attendanceLogs,examScores,charges:charges.map((c)=>({...c,amount_egp:(Number(c.amount_piastres)-Number(c.discount_piastres))/100})),payments:payments.map((p)=>({...p,amount_egp:Number(p.amount_piastres)/100}))});
});
