-- Faslawy 3: do not expose privileged SECURITY DEFINER RPCs to anonymous clients.
REVOKE EXECUTE ON FUNCTION public.create_student_with_limit(UUID,TEXT,TEXT,TEXT,TEXT,TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.create_student_with_limit(UUID,TEXT,TEXT,TEXT,TEXT,TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_student_with_limit(UUID,TEXT,TEXT,TEXT,TEXT,TEXT) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.create_group_with_limit(UUID,TEXT,TEXT,TEXT,INTEGER) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.create_group_with_limit(UUID,TEXT,TEXT,TEXT,INTEGER) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_group_with_limit(UUID,TEXT,TEXT,TEXT,INTEGER) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.create_exam_with_limit(UUID,UUID,TEXT,TEXT,DATE,NUMERIC,TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.create_exam_with_limit(UUID,UUID,TEXT,TEXT,DATE,NUMERIC,TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_exam_with_limit(UUID,UUID,TEXT,TEXT,DATE,NUMERIC,TEXT) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.record_attendance_idempotent(UUID,UUID,UUID,TEXT,UUID,TIMESTAMPTZ) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.record_attendance_idempotent(UUID,UUID,UUID,TEXT,UUID,TIMESTAMPTZ) FROM anon;
GRANT EXECUTE ON FUNCTION public.record_attendance_idempotent(UUID,UUID,UUID,TEXT,UUID,TIMESTAMPTZ) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.reverse_payment_atomic(UUID,UUID,TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.reverse_payment_atomic(UUID,UUID,TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.reverse_payment_atomic(UUID,UUID,TEXT) TO authenticated;
