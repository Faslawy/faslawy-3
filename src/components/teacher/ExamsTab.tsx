import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {Download, GraduationCap} from 'lucide-react';
import {ApiError, apiFetch, downloadCsv} from '../../lib/api';
import type {GroupItem} from './types';

interface ExamItem { id: string; group_id: string; group_name: string; title: string; exam_type: 'mcq' | 'essay'; exam_date: string; max_score: number; graded_count: number; avg_score: number | null }
interface ScoreRow { student_id: string; name: string; numeric_code: string; score: number | null; note: string | null }
interface ExamsTabProps { groups: GroupItem[]; canManageExams: boolean; onNotify: (type: 'ok' | 'err', text: string) => void }

export function ExamsTab({groups, canManageExams, onNotify}: ExamsTabProps) {
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [selectedExam, setSelectedExam] = useState<ExamItem | null>(null);
  const [scoreRows, setScoreRows] = useState<ScoreRow[]>([]);
  const [scoreDrafts, setScoreDrafts] = useState<Record<string, string>>({});
  const [exGroupId, setExGroupId] = useState('');
  const [exTitle, setExTitle] = useState('');
  const [exType, setExType] = useState<'mcq' | 'essay'>('mcq');
  const [exMaxScore, setExMaxScore] = useState('20');

  const loadData = useCallback(async () => {
    try { const res = await apiFetch<{exams: ExamItem[]}>('/api/teacher/exams'); setExams(res.exams); } catch { /* session can still be loading */ }
  }, []);
  useEffect(() => { loadData(); }, [loadData]);

  const openExamGrading = async (ex: ExamItem) => {
    setSelectedExam(ex);
    try {
      const res = await apiFetch<{rows: ScoreRow[]}>(`/api/teacher/exams/${ex.id}/scores`);
      setScoreRows(res.rows);
      setScoreDrafts(Object.fromEntries(res.rows.map((r) => [r.student_id, r.score === null ? '' : String(r.score)])));
    } catch { onNotify('err', 'تعذر تحميل كشف درجات الامتحان.'); }
  };

  const handleCreateExam = async (e: FormEvent) => {
    e.preventDefault();
    const groupId = exGroupId || groups[0]?.id;
    if (!groupId || !exTitle.trim()) return;
    try {
      await apiFetch('/api/teacher/exams', {method: 'POST', body: JSON.stringify({groupId, title: exTitle.trim(), examType: exType, maxScore: Number(exMaxScore) || 20})});
      setExTitle(''); onNotify('ok', 'تم إنشاء الامتحان بنجاح.'); await loadData();
    } catch (err) { onNotify('err', err instanceof ApiError ? err.message : 'تعذر إنشاء الامتحان.'); }
  };

  const saveStudentScore = async (studentId: string) => {
    if (!selectedExam) return;
    const raw = scoreDrafts[studentId]; const score = Number(raw);
    if (raw === '' || Number.isNaN(score)) return;
    try {
      await apiFetch(`/api/teacher/exams/${selectedExam.id}/scores`, {method: 'POST', body: JSON.stringify({studentId, score})});
      onNotify('ok', 'تم حفظ الدرجة.'); await loadData(); await openExamGrading(selectedExam);
    } catch (err) { onNotify('err', err instanceof ApiError ? err.message : 'تعذر حفظ الدرجة.'); }
  };

  return <div className="space-y-6">
    <section className="rounded-2xl border border-[#073D32]/12 bg-white p-5 shadow-xs">
      <h2 className="flex items-center gap-2 text-base font-extrabold text-[#073D32]"><GraduationCap className="h-4 w-4 text-[#0B8060]" />سجل الامتحانات والدرجات</h2>
      {canManageExams && <form onSubmit={handleCreateExam} className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <select value={exGroupId || groups[0]?.id || ''} onChange={(e) => setExGroupId(e.target.value)} className="min-h-[40px] rounded-xl border bg-white px-3 text-xs">{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
        <select value={exType} onChange={(e) => setExType(e.target.value as 'mcq' | 'essay')} className="min-h-[40px] rounded-xl border bg-white px-3 text-xs"><option value="mcq">اختيار من متعدد (MCQ)</option><option value="essay">مقالي (Essay)</option></select>
        <input required value={exTitle} onChange={(e) => setExTitle(e.target.value)} placeholder="اسم الامتحان" className="min-h-[40px] rounded-xl border px-3 text-xs" />
        <div className="flex gap-2"><input required type="number" min="1" dir="ltr" value={exMaxScore} onChange={(e) => setExMaxScore(e.target.value)} placeholder="الدرجة النهائية" className="min-h-[40px] w-full rounded-xl border px-3 text-left text-xs" /><button type="submit" disabled={!groups.length} className="min-h-[40px] rounded-xl bg-[#075B45] px-4 text-xs font-bold text-white">إنشاء</button></div>
      </form>}
      <div className="mt-4 space-y-2">{exams.length === 0 && <p className="rounded-xl bg-[#F5F8F6] p-4 text-xs text-[#64736D]">لا توجد امتحانات مسجلة حتى الآن.</p>}{exams.map((ex) => <div key={ex.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F5F8F6] p-3 text-xs"><div><p className="font-bold text-[#073D32]">{ex.title}</p><p className="text-[11px] text-[#64736D]">{ex.group_name} · {ex.exam_type === 'mcq' ? 'اختيار من متعدد' : 'مقالي'} · النهاية {ex.max_score}{ex.avg_score !== null ? ` · المتوسط: ${Number(ex.avg_score).toFixed(1)}` : ''}</p></div><button type="button" onClick={() => openExamGrading(ex)} className="min-h-[34px] rounded-lg bg-[#073D32] px-3 font-bold text-white">رصد الدرجات ({ex.graded_count})</button></div>)}</div>
    </section>
    {selectedExam && <section className="rounded-2xl border border-[#073D32]/12 bg-white p-5 shadow-xs"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-base font-extrabold text-[#073D32]">رصد درجات: {selectedExam.title} (من {selectedExam.max_score})</h3><button type="button" onClick={() => downloadCsv(`exam-${selectedExam.title}.csv`, ['الكود', 'اسم الطالب', 'الدرجة', 'الدرجة النهائية'], scoreRows.map((r) => [r.numeric_code, r.name, r.score ?? '', selectedExam.max_score]))} className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold"><Download className="h-3.5 w-3.5" />تصدير الدرجات</button></div><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[500px] text-right text-xs"><thead><tr className="border-b bg-[#F5F8F6] text-[#64736D]"><th className="px-3 py-2.5">الكود</th><th className="px-3 py-2.5">الطالب</th><th className="px-3 py-2.5">الدرجة</th><th className="px-3 py-2.5">حفظ</th></tr></thead><tbody className="divide-y">{scoreRows.map((r) => <tr key={r.student_id}><td dir="ltr" className="px-3 py-2 font-bold">{r.numeric_code}</td><td className="px-3 py-2 font-bold">{r.name}</td><td className="px-3 py-2"><input type="number" min="0" max={selectedExam.max_score} step="0.5" dir="ltr" value={scoreDrafts[r.student_id] ?? ''} onChange={(e) => setScoreDrafts({...scoreDrafts, [r.student_id]: e.target.value})} disabled={!canManageExams} className="min-h-[36px] w-24 rounded-lg border px-2 text-left text-xs font-bold" /></td><td className="px-3 py-2">{canManageExams && <button type="button" onClick={() => saveStudentScore(r.student_id)} className="min-h-[34px] rounded-lg bg-[#075B45] px-3 font-bold text-white">حفظ</button>}</td></tr>)}</tbody></table></div></section>}
  </div>;
}
