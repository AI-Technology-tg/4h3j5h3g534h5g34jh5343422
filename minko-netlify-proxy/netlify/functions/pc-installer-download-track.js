const { allowedOrigin, corsHeaders } = require('./_cors');
const {
    ipHash,
    isConfigured,
    blockedClientResponse,
    safeText,
    supabaseRequest
} = require('./_security');

function response(statusCode, headers, body) {
    return {
        statusCode,
        headers: { ...headers, 'Cache-Control': 'no-store' },
        body: body ? JSON.stringify(body) : ''
    };
}

/**
 * Записывает загрузку Windows-установщика с IP-дедупликацией.
 * POST /pc-installer-download-track
 * Возвращает: { success, total, isNew }
 */
exports.handler = async function handler(event) {
    const headers = corsHeaders(event, 'POST, OPTIONS', 'Content-Type');
    if (event.httpMethod === 'OPTIONS') return response(204, headers);
    
    const blocked = blockedClientResponse(event, headers);
    if (blocked) return blocked;
    
    if (event.httpMethod !== 'POST') {
        return response(405, headers, { error: 'Method not allowed' });
    }
    
    if (!allowedOrigin(event)) {
        return response(403, headers, { error: 'Origin not allowed' });
    }
    
    if (!isConfigured()) {
        return response(503, headers, { error: 'Service unavailable' });
    }

    // Хешируем IP посетителя для дедупликации
    const hashedIp = ipHash(event);
    if (!hashedIp || hashedIp.length < 16) {
        return response(400, headers, { error: 'Invalid request' });
    }

    try {
        // Извлекаем user-agent и referrer
        const userAgent = safeText(
            event?.headers?.['user-agent'] || event?.headers?.['User-Agent'],
            512
        ) || null;
        
        const referrer = safeText(
            event?.headers?.referer || event?.headers?.Referer,
            512
        ) || null;

        // Вызываем Supabase RPC с service_role для записи
        const result = await supabaseRequest('/rest/v1/rpc/pc_installer_record_download', {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Prefer': 'return=representation'
            },
            body: JSON.stringify({
                p_ip_hash: hashedIp,
                p_user_agent: userAgent,
                p_referrer: referrer
            })
        });

        const data = await result.json();
        
        if (!data || !data.success) {
            console.error('DOWNLOAD_TRACK_FAILED', data);
            return response(500, headers, { error: 'Failed to record' });
        }

        return response(200, headers, {
            success: true,
            total: data.total || 0,
            isNew: data.is_new || false
        });
        
    } catch (error) {
        console.error('DOWNLOAD_TRACK_ERROR', safeText(error?.message, 240));
        return response(500, headers, { error: 'Internal error' });
    }
};
