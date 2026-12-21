-- Антиспам загрузок PC-установщика: вместо lifetime UNIQUE(ip_hash) — cooldown 24 часа.
-- Сохраняет все существующие строки и pc_installer_stats.total (через COUNT / sync trigger).
-- Идемпотентно: DROP INDEX IF EXISTS / CREATE INDEX IF NOT EXISTS / CREATE OR REPLACE FUNCTION.
-- НЕ применять из агента: только положить в PR; миграцию накатывает владелец/CI.

-- 1) Снимаем постоянный UNIQUE(ip_hash)
DROP INDEX IF EXISTS public.idx_pc_installer_ip_hash_unique;

-- На случай, если уникальность висела как table constraint с тем же смыслом
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.pc_installer_downloads'::regclass
          AND contype = 'u'
          AND conname = 'pc_installer_downloads_ip_hash_key'
    ) THEN
        ALTER TABLE public.pc_installer_downloads
            DROP CONSTRAINT pc_installer_downloads_ip_hash_key;
    END IF;
END $$;

-- 2) Обычный индекс для cooldown-проверки (не уникальный)
CREATE INDEX IF NOT EXISTS idx_pc_installer_ip_hash_downloaded_at
    ON public.pc_installer_downloads (ip_hash, downloaded_at DESC);

-- 3) record_download: 24h anti-spam на ip_hash (без conflict-dedupe по ip)
CREATE OR REPLACE FUNCTION public.pc_installer_record_download(
    p_ip_hash TEXT,
    p_user_agent TEXT DEFAULT NULL,
    p_referrer TEXT DEFAULT NULL,
    p_details JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE PLPGSQL
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_row_count INTEGER := 0;
    v_total BIGINT;
    v_details JSONB := COALESCE(p_details, '{}'::jsonb);
    v_in_cooldown BOOLEAN := false;
BEGIN
    IF char_length(p_ip_hash) < 16 OR char_length(p_ip_hash) > 128 THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'Invalid IP hash',
            'is_new', false,
            'total', 0
        );
    END IF;

    IF jsonb_typeof(v_details) <> 'object' THEN
        v_details := '{}'::jsonb;
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.pc_installer_downloads d
        WHERE d.ip_hash = p_ip_hash
          AND d.downloaded_at > NOW() - INTERVAL '24 hours'
        LIMIT 1
    ) INTO v_in_cooldown;

    IF v_in_cooldown THEN
        SELECT COALESCE(
            (SELECT s.total FROM public.pc_installer_stats s WHERE s.id = 1),
            (SELECT COUNT(*)::BIGINT FROM public.pc_installer_downloads)
        ) INTO v_total;

        RETURN jsonb_build_object(
            'success', true,
            'is_new', false,
            'total', v_total
        );
    END IF;

    INSERT INTO public.pc_installer_downloads (
        ip_hash,
        user_agent,
        referrer,
        country_code,
        country_name,
        region,
        city,
        timezone,
        device_type,
        os_name,
        os_version,
        browser_name,
        browser_version,
        device_model,
        language,
        screen_resolution,
        landing_url,
        external_referrer,
        utm_source,
        utm_medium,
        utm_campaign,
        utm_content,
        utm_term,
        download_source,
        metadata
    )
    VALUES (
        p_ip_hash,
        NULLIF(substring(p_user_agent, 1, 512), ''),
        NULLIF(substring(p_referrer, 1, 512), ''),
        NULLIF(substring(COALESCE(v_details->>'country_code', ''), 1, 16), ''),
        NULLIF(substring(COALESCE(v_details->>'country_name', ''), 1, 120), ''),
        NULLIF(substring(COALESCE(v_details->>'region', ''), 1, 120), ''),
        NULLIF(substring(COALESCE(v_details->>'city', ''), 1, 120), ''),
        NULLIF(substring(COALESCE(v_details->>'timezone', ''), 1, 64), ''),
        CASE
            WHEN COALESCE(v_details->>'device_type', '') IN ('desktop', 'mobile', 'tablet', 'bot', 'unknown')
                THEN v_details->>'device_type'
            ELSE NULL
        END,
        NULLIF(substring(COALESCE(v_details->>'os_name', ''), 1, 64), ''),
        NULLIF(substring(COALESCE(v_details->>'os_version', ''), 1, 64), ''),
        NULLIF(substring(COALESCE(v_details->>'browser_name', ''), 1, 64), ''),
        NULLIF(substring(COALESCE(v_details->>'browser_version', ''), 1, 64), ''),
        NULLIF(substring(COALESCE(v_details->>'device_model', ''), 1, 80), ''),
        NULLIF(substring(COALESCE(v_details->>'language', ''), 1, 32), ''),
        NULLIF(substring(COALESCE(v_details->>'screen_resolution', ''), 1, 32), ''),
        NULLIF(substring(COALESCE(v_details->>'landing_url', ''), 1, 1024), ''),
        NULLIF(substring(COALESCE(v_details->>'external_referrer', ''), 1, 1024), ''),
        NULLIF(substring(COALESCE(v_details->>'utm_source', ''), 1, 200), ''),
        NULLIF(substring(COALESCE(v_details->>'utm_medium', ''), 1, 200), ''),
        NULLIF(substring(COALESCE(v_details->>'utm_campaign', ''), 1, 200), ''),
        NULLIF(substring(COALESCE(v_details->>'utm_content', ''), 1, 200), ''),
        NULLIF(substring(COALESCE(v_details->>'utm_term', ''), 1, 200), ''),
        NULLIF(substring(COALESCE(v_details->>'download_source', ''), 1, 64), ''),
        v_details
    );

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

REVOKE ALL ON FUNCTION public.pc_installer_record_download(TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pc_installer_record_download(TEXT, TEXT, TEXT, JSONB) FROM anon;
REVOKE ALL ON FUNCTION public.pc_installer_record_download(TEXT, TEXT, TEXT, JSONB) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.pc_installer_record_download(TEXT, TEXT, TEXT, JSONB) TO service_role;
