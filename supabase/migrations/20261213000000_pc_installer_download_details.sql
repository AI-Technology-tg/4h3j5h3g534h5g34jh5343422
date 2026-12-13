-- Расширенная телеметрия загрузок PC-установщика: geo, device, attribution → колонки + metadata
-- НЕ применять из агента: только положить в PR; миграцию накатывает владелец/CI
-- (на проде RPC уже может принимать p_details — миграция идемпотентна).

ALTER TABLE public.pc_installer_downloads
    ADD COLUMN IF NOT EXISTS country_code TEXT,
    ADD COLUMN IF NOT EXISTS country_name TEXT,
    ADD COLUMN IF NOT EXISTS region TEXT,
    ADD COLUMN IF NOT EXISTS city TEXT,
    ADD COLUMN IF NOT EXISTS timezone TEXT,
    ADD COLUMN IF NOT EXISTS device_type TEXT,
    ADD COLUMN IF NOT EXISTS os_name TEXT,
    ADD COLUMN IF NOT EXISTS os_version TEXT,
    ADD COLUMN IF NOT EXISTS browser_name TEXT,
    ADD COLUMN IF NOT EXISTS browser_version TEXT,
    ADD COLUMN IF NOT EXISTS device_model TEXT,
    ADD COLUMN IF NOT EXISTS language TEXT,
    ADD COLUMN IF NOT EXISTS screen_resolution TEXT,
    ADD COLUMN IF NOT EXISTS landing_url TEXT,
    ADD COLUMN IF NOT EXISTS external_referrer TEXT,
    ADD COLUMN IF NOT EXISTS utm_source TEXT,
    ADD COLUMN IF NOT EXISTS utm_medium TEXT,
    ADD COLUMN IF NOT EXISTS utm_campaign TEXT,
    ADD COLUMN IF NOT EXISTS utm_content TEXT,
    ADD COLUMN IF NOT EXISTS utm_term TEXT,
    ADD COLUMN IF NOT EXISTS download_source TEXT,
    ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'pc_installer_device_type_check'
    ) THEN
        ALTER TABLE public.pc_installer_downloads
            ADD CONSTRAINT pc_installer_device_type_check
            CHECK (
                device_type IS NULL
                OR device_type IN ('desktop', 'mobile', 'tablet', 'bot', 'unknown')
            );
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_pc_installer_downloaded_country
    ON public.pc_installer_downloads (country_code, downloaded_at DESC);

CREATE INDEX IF NOT EXISTS idx_pc_installer_downloaded_utm_source
    ON public.pc_installer_downloads (utm_source, downloaded_at DESC)
    WHERE utm_source IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pc_installer_download_source
    ON public.pc_installer_downloads (download_source, downloaded_at DESC)
    WHERE download_source IS NOT NULL;

-- Старая 3-аргументная сигнатура (если ещё есть) → заменяем на 4-аргументную с p_details
DROP FUNCTION IF EXISTS public.pc_installer_record_download(TEXT, TEXT, TEXT);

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

REVOKE ALL ON FUNCTION public.pc_installer_record_download(TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pc_installer_record_download(TEXT, TEXT, TEXT, JSONB) FROM anon;
REVOKE ALL ON FUNCTION public.pc_installer_record_download(TEXT, TEXT, TEXT, JSONB) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.pc_installer_record_download(TEXT, TEXT, TEXT, JSONB) TO service_role;
