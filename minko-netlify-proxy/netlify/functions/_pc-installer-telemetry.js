'use strict';

const { safeText } = require('./_security');

const OWN_HOSTS = new Set(['re-minko-anime.com', 'www.re-minko-anime.com']);
const DEVICE_TYPES = new Set(['desktop', 'mobile', 'tablet', 'bot', 'unknown']);
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
const CLICK_IDS = ['ref', 'fbclid', 'gclid', 'yclid', 'ttclid'];

function header(event, name) {
    const headers = event?.headers || {};
    const lower = String(name).toLowerCase();
    if (headers[lower] != null) return headers[lower];
    for (const [key, value] of Object.entries(headers)) {
        if (String(key).toLowerCase() === lower) return value;
    }
    return undefined;
}

function truncate(value, max) {
    const text = safeText(value, max);
    return text || null;
}

function decodeBase64Json(raw) {
    if (!raw || typeof raw !== 'string') return null;
    try {
        const json = Buffer.from(raw, 'base64').toString('utf8');
        const parsed = JSON.parse(json);
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) {
        return null;
    }
}

/**
 * Geo from Netlify context / x-nf-geo / fallback country headers.
 */
function extractGeo(event, context) {
    const out = {};

    const ctxGeo = context?.geo || null;
    if (ctxGeo && typeof ctxGeo === 'object') {
        if (ctxGeo.country?.code) out.country_code = String(ctxGeo.country.code).toUpperCase();
        if (ctxGeo.country?.name) out.country_name = String(ctxGeo.country.name);
        if (ctxGeo.subdivision?.name) out.region = String(ctxGeo.subdivision.name);
        else if (ctxGeo.subdivision?.code) out.region = String(ctxGeo.subdivision.code);
        if (ctxGeo.city) out.city = String(ctxGeo.city);
        if (ctxGeo.timezone) out.timezone = String(ctxGeo.timezone);
        if (ctxGeo.latitude != null) out.latitude = String(ctxGeo.latitude);
        if (ctxGeo.longitude != null) out.longitude = String(ctxGeo.longitude);
        if (ctxGeo.postalCode) out.postal_code = String(ctxGeo.postalCode);
    }

    const nfRaw = header(event, 'x-nf-geo');
    const nfGeo = decodeBase64Json(nfRaw);
    if (nfGeo) {
        const country = nfGeo.country || {};
        const subdivision = nfGeo.subdivision || {};
        if (!out.country_code && country.code) out.country_code = String(country.code).toUpperCase();
        if (!out.country_name && country.name) out.country_name = String(country.name);
        if (!out.region && (subdivision.name || subdivision.code)) {
            out.region = String(subdivision.name || subdivision.code);
        }
        if (!out.city && nfGeo.city) out.city = String(nfGeo.city);
        if (!out.timezone && nfGeo.timezone) out.timezone = String(nfGeo.timezone);
        if (out.latitude == null && nfGeo.latitude != null) out.latitude = String(nfGeo.latitude);
        if (out.longitude == null && nfGeo.longitude != null) out.longitude = String(nfGeo.longitude);
        if (!out.postal_code && nfGeo.postalCode) out.postal_code = String(nfGeo.postalCode);
    }

    if (!out.country_code) {
        const fallback =
            header(event, 'x-country') ||
            header(event, 'cf-ipcountry') ||
            header(event, 'x-vercel-ip-country') ||
            header(event, 'x-geo-country');
        if (fallback && String(fallback).toUpperCase() !== 'XX') {
            out.country_code = String(fallback).trim().toUpperCase().slice(0, 8);
        }
    }

    const cleaned = {};
    for (const [key, value] of Object.entries(out)) {
        const text = truncate(value, key === 'timezone' ? 64 : 120);
        if (text) cleaned[key] = text;
    }
    return cleaned;
}

function matchVersion(ua, pattern) {
    const m = ua.match(pattern);
    return m && m[1] ? m[1] : null;
}

/**
 * Server-side UA + Client Hints parsing for device/OS/browser.
 */
function parseUserAgent(userAgent, clientHints) {
    const ua = String(userAgent || '');
    const hints = clientHints && typeof clientHints === 'object' ? clientHints : {};
    const result = {
        device_type: 'unknown',
        os_name: null,
        os_version: null,
        browser_name: null,
        browser_version: null,
        device_model: null,
        language: null
    };

    const uaLower = ua.toLowerCase();
    const isBot =
        /bot|crawler|spider|slurp|facebookexternalhit|preview|headless|wget|curl|python-requests|httpclient/i.test(
            ua
        );
    const isTablet =
        /ipad|tablet|kindle|playbook|silk|(android(?!.*mobile))/i.test(ua) ||
        (hints.mobile === '?0' && /android/i.test(ua));
    const isMobile =
        hints.mobile === '?1' ||
        /iphone|ipod|android.*mobile|windows phone|mobile|opera mini|iemobile/i.test(ua);

    if (isBot) result.device_type = 'bot';
    else if (isTablet) result.device_type = 'tablet';
    else if (isMobile) result.device_type = 'mobile';
    else if (ua) result.device_type = 'desktop';

    // OS
    if (/windows nt 10\.0/i.test(ua)) {
        result.os_name = 'Windows';
        result.os_version = /windows nt 10\.0; win64; x64/i.test(ua) ? '10/11' : '10';
    } else if (/windows nt 6\.3/i.test(ua)) {
        result.os_name = 'Windows';
        result.os_version = '8.1';
    } else if (/windows nt 6\.1/i.test(ua)) {
        result.os_name = 'Windows';
        result.os_version = '7';
    } else if (/windows/i.test(ua)) {
        result.os_name = 'Windows';
    } else if (/android/i.test(ua)) {
        result.os_name = 'Android';
        result.os_version = matchVersion(ua, /Android\s+([\d._]+)/i);
    } else if (/iphone|ipad|ipod/i.test(ua)) {
        result.os_name = 'iOS';
        result.os_version = matchVersion(ua, /OS\s+([\d_]+)/i)?.replace(/_/g, '.') || null;
    } else if (/mac os x/i.test(ua)) {
        result.os_name = 'macOS';
        result.os_version = matchVersion(ua, /Mac OS X\s+([\d_]+)/i)?.replace(/_/g, '.') || null;
    } else if (/cros/i.test(ua)) {
        result.os_name = 'Chrome OS';
    } else if (/linux/i.test(ua)) {
        result.os_name = 'Linux';
    }

    if (hints.platform) {
        const plat = String(hints.platform).replace(/"/g, '');
        if (plat && !result.os_name) result.os_name = plat;
    }

    // Browser (order matters: Yandex / Edge / Opera before Chrome)
    if (/YaBrowser\/([\d.]+)/i.test(ua)) {
        result.browser_name = 'Yandex Browser';
        result.browser_version = matchVersion(ua, /YaBrowser\/([\d.]+)/i);
    } else if (/Edg\/([\d.]+)/i.test(ua) || /Edge\/([\d.]+)/i.test(ua)) {
        result.browser_name = 'Edge';
        result.browser_version = matchVersion(ua, /(?:Edg|Edge)\/([\d.]+)/i);
    } else if (/OPR\/([\d.]+)/i.test(ua) || /Opera\/([\d.]+)/i.test(ua)) {
        result.browser_name = 'Opera';
        result.browser_version = matchVersion(ua, /(?:OPR|Opera)\/([\d.]+)/i);
    } else if (/SamsungBrowser\/([\d.]+)/i.test(ua)) {
        result.browser_name = 'Samsung Internet';
        result.browser_version = matchVersion(ua, /SamsungBrowser\/([\d.]+)/i);
    } else if (/Firefox\/([\d.]+)/i.test(ua)) {
        result.browser_name = 'Firefox';
        result.browser_version = matchVersion(ua, /Firefox\/([\d.]+)/i);
    } else if (/\bwv\b/i.test(ua) || /; wv\)/i.test(ua)) {
        result.browser_name = 'Android WebView';
        result.browser_version = matchVersion(ua, /Chrome\/([\d.]+)/i);
    } else if (/Instagram/i.test(ua)) {
        result.browser_name = 'Instagram';
        result.browser_version = matchVersion(ua, /Instagram\s+([\d.]+)/i);
    } else if (/WhatsApp/i.test(ua)) {
        result.browser_name = 'WhatsApp';
        result.browser_version = matchVersion(ua, /WhatsApp\/([\d.]+)/i);
    } else if (/Telegram/i.test(ua)) {
        result.browser_name = 'Telegram';
        result.browser_version = matchVersion(ua, /Telegram[^\d]*([\d.]+)/i);
    } else if (/CriOS\/([\d.]+)/i.test(ua)) {
        result.browser_name = 'Chrome';
        result.browser_version = matchVersion(ua, /CriOS\/([\d.]+)/i);
    } else if (/FxiOS\/([\d.]+)/i.test(ua)) {
        result.browser_name = 'Firefox';
        result.browser_version = matchVersion(ua, /FxiOS\/([\d.]+)/i);
    } else if (/Chrome\/([\d.]+)/i.test(ua) && !/Chromium/i.test(ua)) {
        result.browser_name = 'Chrome';
        result.browser_version = matchVersion(ua, /Chrome\/([\d.]+)/i);
    } else if (/Safari\/([\d.]+)/i.test(ua) && /Version\/([\d.]+)/i.test(ua)) {
        result.browser_name = 'Safari';
        result.browser_version = matchVersion(ua, /Version\/([\d.]+)/i);
    } else if (/Safari\/([\d.]+)/i.test(ua)) {
        result.browser_name = 'Safari';
        result.browser_version = matchVersion(ua, /Safari\/([\d.]+)/i);
    } else if (hints.brands) {
        result.browser_name = String(hints.brands).slice(0, 80);
    }

    // Device model (Android / iPhone generic)
    const androidModel = ua.match(/;\s*([^;)]+)\s+Build\//i);
    if (androidModel && androidModel[1] && !/wv|Linux|Android/i.test(androidModel[1].trim())) {
        result.device_model = androidModel[1].trim().slice(0, 80);
    } else if (/iPhone/i.test(ua)) {
        result.device_model = 'iPhone';
    } else if (/iPad/i.test(ua)) {
        result.device_model = 'iPad';
    }

    if (uaLower.includes('sm-') && !result.device_model) {
        const sm = ua.match(/\b(SM-[A-Z0-9]+)\b/i);
        if (sm) result.device_model = sm[1];
    }

    return result;
}

function parseQueryParams(urlLike) {
    const out = {};
    if (!urlLike) return out;
    try {
        const url = new URL(String(urlLike), 'https://re-minko-anime.com');
        for (const key of [...UTM_KEYS, ...CLICK_IDS]) {
            const value = url.searchParams.get(key);
            if (value) out[key] = truncate(value, 200);
        }
    } catch (_) {
        /* ignore */
    }
    return out;
}

function isOwnHost(urlLike) {
    try {
        const host = new URL(String(urlLike)).hostname.toLowerCase();
        return OWN_HOSTS.has(host);
    } catch (_) {
        return false;
    }
}

function externalReferrer(value) {
    const text = truncate(value, 1024);
    if (!text) return null;
    if (isOwnHost(text)) return null;
    return text;
}

function pickLanguage(acceptLanguage, clientLanguage) {
    if (clientLanguage) return truncate(clientLanguage, 32);
    const raw = String(acceptLanguage || '');
    if (!raw) return null;
    const first = raw.split(',')[0] || '';
    return truncate(first.split(';')[0], 32);
}

function normalizeDeviceType(value) {
    const v = String(value || '')
        .toLowerCase()
        .trim();
    return DEVICE_TYPES.has(v) ? v : null;
}

/**
 * Merge client body + server geo/UA/headers into sanitized p_details.
 */
function buildDetails({ body, event, context, userAgent }) {
    const client = body && typeof body === 'object' ? body : {};
    const hints = {
        brands: header(event, 'sec-ch-ua'),
        mobile: header(event, 'sec-ch-ua-mobile'),
        platform: header(event, 'sec-ch-ua-platform')
    };

    const uaParsed = parseUserAgent(userAgent, hints);
    const geo = extractGeo(event, context);
    const acceptLang = header(event, 'accept-language');

    const landingUrl = truncate(client.landing_url || client.landingUrl, 1024);
    const clientExternal = externalReferrer(client.external_referrer || client.externalReferrer);
    const headerReferrer = truncate(
        header(event, 'referer') || header(event, 'referrer'),
        1024
    );

    const fromLanding = parseQueryParams(landingUrl);
    const fromReferrer = parseQueryParams(clientExternal || headerReferrer);

    const details = {
        ...geo,
        device_type:
            normalizeDeviceType(client.device_type) ||
            uaParsed.device_type ||
            'unknown',
        os_name: truncate(client.os_name || uaParsed.os_name, 64),
        os_version: truncate(client.os_version || uaParsed.os_version, 64),
        browser_name: truncate(client.browser_name || uaParsed.browser_name, 64),
        browser_version: truncate(client.browser_version || uaParsed.browser_version, 64),
        device_model: truncate(client.device_model || uaParsed.device_model, 80),
        language: pickLanguage(acceptLang, client.language),
        screen_resolution: truncate(client.screen_resolution || client.screenResolution, 32),
        timezone: truncate(client.timezone || geo.timezone, 64),
        landing_url: landingUrl,
        external_referrer: clientExternal || externalReferrer(headerReferrer),
        download_source: truncate(client.download_source || client.downloadSource || 'unknown', 64),
        platform: truncate(client.platform || hints.platform, 64),
        touch_points:
            client.touch_points != null
                ? truncate(String(client.touch_points), 8)
                : client.touchPoints != null
                  ? truncate(String(client.touchPoints), 8)
                  : null,
        color_scheme: truncate(client.color_scheme || client.colorScheme, 16),
        sec_ch_ua: truncate(hints.brands, 256),
        sec_ch_ua_mobile: truncate(hints.mobile, 16),
        sec_ch_ua_platform: truncate(hints.platform, 64)
    };

    for (const key of UTM_KEYS) {
        details[key] =
            truncate(client[key], 200) || fromLanding[key] || fromReferrer[key] || null;
    }
    for (const key of CLICK_IDS) {
        const value = truncate(client[key], 200) || fromLanding[key] || fromReferrer[key] || null;
        if (value) details[key] = value;
    }

    // Preserve extra useful client fields (non-secret)
    const extras = [
        'ua_brands',
        'ua_mobile',
        'ua_platform',
        'viewport_width',
        'viewport_height',
        'hardware_concurrency',
        'device_memory'
    ];
    for (const key of extras) {
        if (client[key] != null && details[key] == null) {
            details[key] = truncate(String(client[key]), 120);
        }
    }

    const cleaned = {};
    for (const [key, value] of Object.entries(details)) {
        if (value == null || value === '') continue;
        cleaned[key] = value;
    }
    return cleaned;
}

module.exports = {
    OWN_HOSTS,
    buildDetails,
    decodeBase64Json,
    extractGeo,
    externalReferrer,
    isOwnHost,
    parseQueryParams,
    parseUserAgent
};
