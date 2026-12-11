-- Счётчик загрузок Windows-установщика Re - Minko с защитой от накрутки (IP-дедупликация)
-- Идемпотентная миграция: можно применять повторно

-- Таблица загрузок: хранит хеш IP-адреса для дедупликации
CREATE TABLE IF NOT EXISTS public.pc_installer_downloads (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    ip_hash TEXT NOT NULL,
    downloaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    user_agent TEXT,
    referrer TEXT,
    -- Индекс для быстрой проверки уникальности IP
    CONSTRAINT pc_installer_ip_hash_len CHECK (char_length(ip_hash) >= 16 AND char_length(ip_hash) <= 128),
    CONSTRAINT pc_installer_user_agent_len CHECK (user_agent IS NULL OR char_length(user_agent) <= 512),
    CONSTRAINT pc_installer_referrer_len CHECK (referrer IS NULL OR char_length(referrer) <= 512)
);

-- Уникальный индекс: один IP = одна запись (дедупликация)
CREATE UNIQUE INDEX IF NOT EXISTS idx_pc_installer_ip_hash_unique 
    ON public.pc_installer_downloads(ip_hash);

-- Индекс для быстрого подсчёта и сортировки
CREATE INDEX IF NOT EXISTS idx_pc_installer_downloaded_at 
    ON public.pc_installer_downloads(downloaded_at DESC);

-- RLS: только service_role может писать; все (включая anon) могут читать через RPC
ALTER TABLE public.pc_installer_downloads ENABLE ROW LEVEL SECURITY;

-- Политика: только service_role может INSERT/UPDATE/DELETE (запись через Netlify Function)
DROP POLICY IF EXISTS "pc_installer_downloads_service_write" ON public.pc_installer_downloads;
CREATE POLICY "pc_installer_downloads_service_write" ON public.pc_installer_downloads
    FOR ALL TO service_role
    USING (true)
    WITH CHECK (true);

-- Политика: создатель сайта может читать детали
DROP POLICY IF EXISTS "pc_installer_downloads_creator_select" ON public.pc_installer_downloads;
CREATE POLICY "pc_installer_downloads_creator_select" ON public.pc_installer_downloads
    FOR SELECT TO authenticated
    USING (public.is_site_creator_user_id((select auth.uid())));

-- RPC: получить текущий счётчик загрузок (доступен всем, включая anon)
CREATE OR REPLACE FUNCTION public.pc_installer_download_count()
RETURNS BIGINT
LANGUAGE SQL
SECURITY DEFINER
STABLE
AS $$
    SET search_path = public, pg_temp;
    SELECT COUNT(*)::BIGINT
    FROM public.pc_installer_downloads;
$$;

-- Права на выполнение RPC для всех
REVOKE ALL ON FUNCTION public.pc_installer_download_count() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pc_installer_download_count() TO anon, authenticated, service_role;

-- RPC: записать загрузку (вызывается только из Netlify Function с service_role)
-- Возвращает: { success: true, is_new: true/false, total: N }
CREATE OR REPLACE FUNCTION public.pc_installer_record_download(
    p_ip_hash TEXT,
    p_user_agent TEXT DEFAULT NULL,
    p_referrer TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE PLPGSQL
SECURITY DEFINER
AS $$
DECLARE
    v_row_count INTEGER := 0;
    v_total BIGINT;
BEGIN
    SET search_path = public, pg_temp;
    
    -- Проверка длины хеша
    IF char_length(p_ip_hash) < 16 OR char_length(p_ip_hash) > 128 THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'Invalid IP hash',
            'is_new', false,
            'total', 0
        );
    END IF;

    -- Пытаемся вставить запись (ON CONFLICT DO NOTHING — дедупликация)
    INSERT INTO public.pc_installer_downloads (ip_hash, user_agent, referrer)
    VALUES (
        p_ip_hash,
        NULLIF(substring(p_user_agent, 1, 512), ''),
        NULLIF(substring(p_referrer, 1, 512), '')
    )
    ON CONFLICT (ip_hash) DO NOTHING;

    -- Проверяем, была ли вставка
    GET DIAGNOSTICS v_row_count = ROW_COUNT;

    -- Получаем текущий счётчик
    SELECT COUNT(*) INTO v_total FROM public.pc_installer_downloads;

    RETURN jsonb_build_object(
        'success', true,
        'is_new', v_row_count > 0,
        'total', v_total
    );
END;
$$;

-- Права на выполнение только для service_role
REVOKE ALL ON FUNCTION public.pc_installer_record_download(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pc_installer_record_download(TEXT, TEXT, TEXT) TO service_role;

-- Гранты на таблицу
GRANT SELECT ON public.pc_installer_downloads TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pc_installer_downloads TO service_role;
