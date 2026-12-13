const { allowedOrigin, corsHeaders } = require('./_cors');
const {
    ipHash,
    isConfigured,
    blockedClientResponse,
    safeText,
    supabaseRequest
} = require('./_security');
const { buildDetails } = require('./_pc-installer-telemetry');

function response(statusCode, headers, body) {
    return {
        statusCode,
        headers: { ...headers, 'Cache-Control': 'no-store' },
        body: body ? JSON.stringify(body) : ''
    };
}

function parseBody(event) {
    if (!event?.body) return {};
    if (Buffer.byteLength(event.body || '', 'utf8') > 16384) {
        const err = new Error('payload_too_large');
        err.code = 'payload_too_large';
        throw err;
    }
    try {
        const parsed = JSON.parse(event.body || '{}');
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
        return {};
    }
}

/**
 * Записывает загрузку Windows-установщика с IP-дедупликацией и расширенной телеметрией.
 * POST /pc-installer-download-track
 * Body (optional JSON): attribution + device fields → p_details
 * Возвращает: { success, total, isNew }
 */
exports.handler = async function handler(event, context) {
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

    // Хешируем IP посетителя для дедупликации (сырой IP не храним)
    const hashedIp = ipHash(event);
    if (!hashedIp || hashedIp.length < 16) {
        return response(400, headers, { error: 'Invalid request' });
    }

    let body;
    try {
        body = parseBody(event);
    } catch (error) {
        if (error?.code === 'payload_too_large') {
            return response(413, headers, { error: 'Payload too large' });
        }
        body = {};
    }

    try {
        const userAgent =
            safeText(
                event?.headers?.['user-agent'] || event?.headers?.['User-Agent'],
                512
            ) || null;

        const referrer =
            safeText(event?.headers?.referer || event?.headers?.Referer, 512) || null;

        const details = buildDetails({
            body,
            event,
            context,
            userAgent
        });

        // supabaseRequest уже возвращает распарсенный JSON (не Response)
        const data = await supabaseRequest('/rest/v1/rpc/pc_installer_record_download', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Prefer: 'return=representation'
            },
            body: JSON.stringify({
                p_ip_hash: hashedIp,
                p_user_agent: userAgent,
                p_referrer: referrer,
                p_details: details
            })
        });

        if (!data || !data.success) {
            console.error('DOWNLOAD_TRACK_FAILED', safeText(JSON.stringify(data), 240));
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

// Exported for unit tests
exports._test = {
    parseBody,
    buildDetails
};
