-- Faslawy 3: student identities, self-service read access, and no homework scope.
-- This migration is additive to the audited baseline and is intended for the new project only.

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('super_admin', 'teacher_admin', 'assistant', 'student', 'guardian'));

ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.profiles(user_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS account_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (account_status IN ('pending', 'active', 'suspended')),
  ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT true;

CREATE UNIQUE INDEX IF NOT EXISTS idx_students_user_id ON public.students(user_id) WHERE user_id IS NOT NULL;

-- Homework is intentionally outside Faslawy 3. Dropping with CASCADE also removes its old RLS policies.
DROP TABLE IF EXISTS public.homework_submissions CASCADE;
DROP TABLE IF EXISTS public.homework CASCADE;

ALTER TABLE public.assistant_permissions DROP CONSTRAINT IF EXISTS assistant_permissions_permission_key_check;
ALTER TABLE public.assistant_permissions ADD CONSTRAINT assistant_permissions_permission_key_check
  CHECK (permission_key IN (
    'attendance_scan', 'attendance_edit', 'students_manage', 'groups_manage',
    'finance_collect', 'finance_expenses', 'finance_daily_close',
    'finance_profit_reports', 'exams_manage', 'whatsapp_prepare', 'portal_invites'
  ));

CREATE OR REPLACE FUNCTION app.student_is_self(p_student_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, app
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.students s
    JOIN public.profiles p ON p.user_id = s.user_id
    WHERE s.id = p_student_id
      AND s.user_id = auth.uid()
      AND p.role = 'student'
      AND p.status = 'active'
      AND s.account_status = 'active'
      AND s.status = 'active'
  );
$$;

DROP POLICY IF EXISTS students_select_self ON public.students;
CREATE POLICY students_select_self ON public.students FOR SELECT
  USING (user_id = auth.uid() AND account_status = 'active');

DROP POLICY IF EXISTS group_students_select_self ON public.group_students;
CREATE POLICY group_students_select_self ON public.group_students FOR SELECT
  USING (app.student_is_self(student_id));

DROP POLICY IF EXISTS groups_select_self ON public.groups;
CREATE POLICY groups_select_self ON public.groups FOR SELECT
  USING (id IN (SELECT gs.group_id FROM public.group_students gs WHERE app.student_is_self(gs.student_id)));

DROP POLICY IF EXISTS exams_select_self ON public.exams;
CREATE POLICY exams_select_self ON public.exams FOR SELECT
  USING (id IN (
    SELECT e.id FROM public.exams e
    JOIN public.group_students gs ON gs.group_id = e.group_id
    WHERE app.student_is_self(gs.student_id) AND gs.effective_to IS NULL
  ));

DROP POLICY IF EXISTS exam_scores_select_self ON public.exam_scores;
CREATE POLICY exam_scores_select_self ON public.exam_scores FOR SELECT
  USING (student_id IN (SELECT s.id FROM public.students s WHERE s.user_id = auth.uid()));

DROP POLICY IF EXISTS attendance_select_self ON public.attendance;
CREATE POLICY attendance_select_self ON public.attendance FOR SELECT
  USING (app.student_is_self(student_id));

GRANT EXECUTE ON FUNCTION app.student_is_self(UUID) TO authenticated;
COMMENT ON COLUMN public.students.user_id IS 'Independent Supabase Auth identity for the student; never use numeric_code as authentication.';
COMMENT ON TABLE public.students IS 'Faslawy 3 student registry with independent login identity and tenant isolation.';
