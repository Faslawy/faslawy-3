-- The redemption RPC requires auth.uid() and must never be callable by anon.
REVOKE EXECUTE ON FUNCTION public.redeem_portal_invite_atomic(TEXT, UUID, TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.redeem_portal_invite_atomic(TEXT, UUID, TEXT, TEXT) TO authenticated;
