-- Atomic one-time portal redemption. Auth user creation remains the only server-admin operation.
CREATE OR REPLACE FUNCTION public.redeem_portal_invite_atomic(
  p_invite_code_hash TEXT,
  p_guardian_user_id UUID,
  p_display_name TEXT,
  p_phone TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE v_inv public.portal_invites; v_profile public.profiles;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> p_guardian_user_id THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT * INTO v_inv FROM public.portal_invites WHERE invite_code_hash=p_invite_code_hash FOR UPDATE;
  IF NOT FOUND OR v_inv.revoked_at IS NOT NULL OR v_inv.redeemed_at IS NOT NULL THEN RAISE EXCEPTION 'INVITE_INVALID'; END IF;
  IF v_inv.expires_at < now() THEN RAISE EXCEPTION 'INVITE_EXPIRED'; END IF;
  INSERT INTO public.profiles(user_id,display_name,phone,role,status)
    VALUES (p_guardian_user_id,trim(p_display_name),p_phone,'guardian','active')
    ON CONFLICT (user_id) DO UPDATE SET display_name=EXCLUDED.display_name, phone=EXCLUDED.phone;
  INSERT INTO public.guardian_links(guardian_user_id,teacher_id,student_id,status,revoked_at)
    VALUES (p_guardian_user_id,v_inv.teacher_id,v_inv.student_id,'active',NULL)
    ON CONFLICT (guardian_user_id,student_id) DO UPDATE SET status='active',revoked_at=NULL,teacher_id=EXCLUDED.teacher_id;
  UPDATE public.portal_invites SET redeemed_at=now(),redeemed_by=p_guardian_user_id WHERE id=v_inv.id;
  INSERT INTO public.audit_logs(actor_id,actor_role,tenant_id,action,entity,entity_id)
    VALUES (p_guardian_user_id,'guardian',v_inv.teacher_id,'portal_invite_redeem','guardian_links',v_inv.student_id::text);
  RETURN jsonb_build_object('student_id',v_inv.student_id,'teacher_id',v_inv.teacher_id);
END; $$;
GRANT EXECUTE ON FUNCTION public.redeem_portal_invite_atomic(TEXT,UUID,TEXT,TEXT) TO authenticated;
