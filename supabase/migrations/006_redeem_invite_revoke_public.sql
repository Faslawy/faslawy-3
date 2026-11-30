-- Remove PostgreSQL's default PUBLIC execute privilege; authenticated is the only caller.
REVOKE EXECUTE ON FUNCTION public.redeem_portal_invite_atomic(TEXT, UUID, TEXT, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.redeem_portal_invite_atomic(TEXT, UUID, TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.redeem_portal_invite_atomic(TEXT, UUID, TEXT, TEXT) TO authenticated;
