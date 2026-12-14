'use strict';

/**
 * Public Windows installer gate.
 * GET/HEAD /pc-installer-download
 * - mobile/tablet UA → 302 to home download section (no .exe)
 * - desktop browsers + Re-Minko app/installer → 302 to the real .exe on api host
 */

const {
    shouldBlockInstallerDownload,
    userAgentFrom
} = require('./_pc-installer-ua');

const INSTALLER_URL =
    process.env.REMINKO_PC_INSTALLER_URL ||
    'https://api.re-minko-anime.com/data/installers/Re-Minko-Installer.exe';

const HOME_DOWNLOAD =
    process.env.REMINKO_PC_DOWNLOAD_HOME ||
    'https://re-minko-anime.com/#pc-release';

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

    return response(302, {
        Location: INSTALLER_URL,
        'Access-Control-Allow-Origin': '*',
        'X-Re-Minko-Installer': 'desktop-ok'
    });
};

exports._test = {
    shouldBlockInstallerDownload,
    INSTALLER_URL,
    HOME_DOWNLOAD
};
