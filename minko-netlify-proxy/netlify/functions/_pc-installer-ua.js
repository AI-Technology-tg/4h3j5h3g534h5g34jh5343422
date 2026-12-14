'use strict';

/**
 * UA-gate for the public Windows installer (.exe).
 * Desktop browsers + Re-Minko desktop/updater/installer clients are allowed.
 * Phones, tablets, and in-app WebViews are denied.
 */

const DESKTOP_APP_UA =
    /Re-Minko(?:-WinUI|-Installer|-Desktop)?(?:\/|\s|$)|ReMinko(?:Installer|Update)?/i;

const MOBILE_UA =
    /(?:iphone|ipod|ipad|android|webos|blackberry|bb10|iemobile|opera mini|opera mobi|mobile(?:\s|;|\/)|tablet|kindle|silk|playbook|fennec|harmonyos|huaweibrowser|yabrowser\/.*mobile|instagram|fbav|fb_iab|line\/|micromessenger|tiktok|bytedance|vk_app|vkandroid|vkiOS|telegram(?:-android|-ios)?|ya(?:ndex)?(?:search)?app|samsungbrowser\/.*mobile)/i;

function header(event, name) {
    const headers = (event && event.headers) || {};
    const want = String(name || '').toLowerCase();
    for (const key of Object.keys(headers)) {
        if (String(key).toLowerCase() === want) return headers[key];
    }
    return '';
}

function userAgentFrom(eventOrUa) {
    if (typeof eventOrUa === 'string') return eventOrUa;
    return String(
        header(eventOrUa, 'user-agent') || header(eventOrUa, 'User-Agent') || ''
    );
}

function clientHintMobile(event) {
    const v = String(header(event, 'sec-ch-ua-mobile') || '').trim();
    return v === '?1';
}

function isDesktopAppUserAgent(ua) {
    return DESKTOP_APP_UA.test(String(ua || ''));
}

function isMobileOrTabletUserAgent(ua) {
    const s = String(ua || '');
    if (!s) return false;
    if (isDesktopAppUserAgent(s)) return false;
    return MOBILE_UA.test(s);
}

/**
 * @param {object|string} eventOrUa Netlify event or raw UA string
 * @returns {boolean} true → refuse public .exe download
 */
function shouldBlockInstallerDownload(eventOrUa) {
    if (typeof eventOrUa === 'string') {
        return isMobileOrTabletUserAgent(eventOrUa);
    }
    const ua = userAgentFrom(eventOrUa);
    if (isDesktopAppUserAgent(ua)) return false;
    if (clientHintMobile(eventOrUa)) return true;
    return isMobileOrTabletUserAgent(ua);
}

module.exports = {
    DESKTOP_APP_UA,
    MOBILE_UA,
    userAgentFrom,
    isDesktopAppUserAgent,
    isMobileOrTabletUserAgent,
    shouldBlockInstallerDownload
};
