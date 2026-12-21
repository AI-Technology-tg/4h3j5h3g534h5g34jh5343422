'use strict';

/**
 * Public Windows installer gate.
 * GET/HEAD /pc-installer-download
 * - mobile/tablet UA → 302 to home download section (no .exe)
 * - desktop browsers + Re-Minko app/installer → 302 to the real .exe on api host
 * - real GET downloads are recorded via Supabase before redirect (HEAD/bots/prefetch skipped)
 */

const {
    shouldBlockInstallerDownload,
    userAgentFrom
} = require('./_pc-installer-ua');
const {
    ipHash,
    isConfigured,
    safeText,
    supabaseRequest
} = require('./_security');
const { buildDetails } = require('./_pc-installer-telemetry');

const INSTALLER_URL =
    process.env.REMINKO_PC_INSTALLER_URL ||
    'https://api.re-minko-anime.com/data/installers/Re-Minko-Installer.exe';

const HOME_DOWNLOAD =
    process.env.REMINKO_PC_DOWNLOAD_HOME ||
    'https://re-minko-anime.com/#pc-release';

const BOT_UA_RE =
    /bot|crawler|spider|slurp|facebookexternalhit|preview|headless|wget|curl|python-requests|httpclient|semrush|ahrefs|bingpreview|discordbot|telegrambot|whatsapp|slackbot|linkedinbot|embedly|quora link preview|pinterest|vkshare/i;

function header(event, name) {
    const headers = (event && event.headers) || {};
    const want = String(name || '').toLowerCase();
    for (const key of Object.keys(headers)) {
        if (String(key).toLowerCase() === want) return headers[key];
    }
    return '';
}

function response(statusCode, headers, body) {
    return {
        statusCode,
        headers: {
            'Cache-Control': 'no-store, max-age=0',
            ...headers
        },
        body: body == null ? '' : body
    };
}

function isBotOrPrefetch(event, method) {
    if (method === 'HEAD') return true;

    const purpose = String(
        header(event, 'purpose') ||
            header(event, 'sec-purpose') ||
            header(event, 'x-purpose') ||
            ''
    );
    if (/prefetch|preview/i.test(purpose)) return true;

    const dest = String(header(event, 'sec-fetch-dest') || '').toLowerCase();
    if (dest === 'empty' && /prefetch/i.test(purpose)) return true;

    const ua = userAgentFrom(event);
    if (!ua) return true;
    if (BOT_UA_RE.test(ua)) return true;

    try {
        const details = buildDetails({
            body: {},
            event,
            context: null,
            userAgent: ua
        });
        if (details && details.device_type === 'bot') return true;
    } catch (_) {
        /* ignore */
    }

    return false;
}

async function recordDesktopDownload(event) {
    if (!isConfigured()) return null;

    const hashedIp = ipHash(event);
    if (!hashedIp || hashedIp.length < 16) return null;

    const userAgent = safeText(userAgentFrom(event), 512) || null;
    const referrer =
        safeText(header(event, 'referer') || header(event, 'Referer'), 512) || null;

    let details = { download_source: 'gate' };
    try {
        details = buildDetails({
            body: { download_source: 'gate' },
            event,
            context: null,
            userAgent
        });
        if (!details.download_source) details.download_source = 'gate';
    } catch (_) {
        details = { download_source: 'gate' };
    }

    return supabaseRequest('/rest/v1/rpc/pc_installer_record_download', {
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
}

exports.handler = async function handler(event) {
    const method = String(event?.httpMethod || 'GET').toUpperCase();
    if (method === 'OPTIONS') {
        return response(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS'
        });
    }
    if (method !== 'GET' && method !== 'HEAD') {
        return response(
            405,
            { 'Content-Type': 'application/json; charset=utf-8' },
            JSON.stringify({ error: 'method_not_allowed' })
        );
    }

    const blocked = shouldBlockInstallerDownload(event);
    if (blocked) {
        return response(302, {
            Location: HOME_DOWNLOAD,
            'Access-Control-Allow-Origin': '*',
            'X-Re-Minko-Installer': 'mobile-blocked',
            'X-Re-Minko-UA': String(userAgentFrom(event) || '').slice(0, 120)
        });
    }

    let tracked = 'skipped';
    if (method === 'GET' && !isBotOrPrefetch(event, method)) {
        try {
            const data = await recordDesktopDownload(event);
            if (data && data.success) {
                tracked = data.is_new ? 'recorded' : 'cooldown';
            } else if (data) {
                tracked = 'failed';
            } else {
                tracked = 'unconfigured';
            }
        } catch (error) {
            tracked = 'error';
            console.error(
                'PC_INSTALLER_DOWNLOAD_TRACK_ERROR',
                safeText(error && error.message, 240)
            );
        }
    }

    return response(302, {
        Location: INSTALLER_URL,
        'Access-Control-Allow-Origin': '*',
        'X-Re-Minko-Installer': 'desktop-ok',
        'X-Re-Minko-Download-Tracked': tracked
    });
};

exports._test = {
    shouldBlockInstallerDownload,
    isBotOrPrefetch,
    INSTALLER_URL,
    HOME_DOWNLOAD
};
