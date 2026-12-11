-- Live-счётчик загрузок + закрытие EXECUTE на record_download для anon/authenticated
-- НЕ применять из агента: только положить в PR; миграцию накатывает владелец/CI.

-- 1) Публичный singleton (без ip_hash) для Realtime / лёгкого SELECT
CREATE TABLE IF NOT EXISTS public.pc_installer_stats (
    id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    total BIGINT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.pc_installer_stats (id, total, updated_at)
SELECT 1, COUNT(*)::BIGINT, NOW()
FROM public.pc_installer_downloads
ON CONFLICT (id) DO UPDATE
SET
    total = EXCLUDED.total,
    updated_at = NOW();

ALTER TABLE public.pc_installer_stats ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pc_installer_stats_public_select" ON public.pc_installer_stats;
CREATE POLICY "pc_installer_stats_public_select" ON public.pc_installer_stats
    FOR SELECT TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "pc_installer_stats_service_write" ON public.pc_installer_stats;
CREATE POLICY "pc_installer_stats_service_write" ON public.pc_installer_stats
    FOR ALL TO service_role
    USING (true)
    WITH CHECK (true);

GRANT SELECT ON public.pc_installer_stats TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pc_installer_stats TO service_role;

CREATE OR REPLACE FUNCTION public.pc_installer_sync_stats()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    INSERT INTO public.pc_installer_stats (id, total, updated_at)
    VALUES (1, (SELECT COUNT(*)::BIGINT FROM public.pc_installer_downloads), NOW())
    ON CONFLICT (id) DO UPDATE
    SET
        total = EXCLUDED.total,
        updated_at = NOW();
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_pc_installer_sync_stats ON public.pc_installer_downloads;
CREATE TRIGGER trg_pc_installer_sync_stats
    AFTER INSERT OR DELETE ON public.pc_installer_downloads
    FOR EACH STATEMENT
    EXECUTE FUNCTION public.pc_installer_sync_stats();

-- 2) record_download: синхронизирует stats и остаётся только для service_role
CREATE OR REPLACE FUNCTION public.pc_installer_record_download(
    p_ip_hash TEXT,
    p_user_agent TEXT DEFAULT NULL,
    p_referrer TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_row_count INTEGER := 0;
    v_total BIGINT;
BEGIN
    IF char_length(p_ip_hash) < 16 OR char_length(p_ip_hash) > 128 THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'Invalid IP hash',
            'is_new', false,
            'total', 0
        );
    END IF;

    INSERT INTO public.pc_installer_downloads (ip_hash, user_agent, referrer)
    VALUES (
        p_ip_hash,
        NULLIF(substring(p_user_agent, 1, 512), ''),
        NULLIF(substring(p_referrer, 1, 512), '')
    )
    ON CONFLICT (ip_hash) DO NOTHING;

    GET DIAGNOSTICS v_row_count = ROW_COUNT;

    SELECT COUNT(*) INTO v_total FROM public.pc_installer_downloads;

    INSERT INTO public.pc_installer_stats (id, total, updated_at)
    VALUES (1, v_total, NOW())
    ON CONFLICT (id) DO UPDATE
    SET
        total = EXCLUDED.total,
        updated_at = NOW();

    RETURN jsonb_build_object(
        'success', true,
        'is_new', v_row_count > 0,
        'total', v_total
    );
END;
$$;

-- Важно: REVOKE FROM PUBLIC недостаточно — у anon/authenticated могут быть прямые GRANT
-- (дефолтные привилегии Supabase). Явно забираем EXECUTE у публичных ролей.
REVOKE ALL ON FUNCTION public.pc_installer_record_download(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pc_installer_record_download(TEXT, TEXT, TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.pc_installer_record_download(TEXT, TEXT, TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.pc_installer_record_download(TEXT, TEXT, TEXT) TO service_role;

DO $$
BEGIN
    BEGIN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.pc_installer_stats;
    EXCEPTION
        WHEN duplicate_object THEN NULL;
        WHEN undefined_object THEN NULL;
    END;
END $$;
