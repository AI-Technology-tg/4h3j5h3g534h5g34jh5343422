(function () {
    'use strict';

    var OPEN_AT = Date.parse('2026-12-12T00:00:00+01:00');
    var FILE = 'https://api.re-minko-anime.com/data/installers/Re-Minko-Installer.exe';
    var TRACK_ENDPOINT = '/pc-installer-download-track';
    var DEDUP_KEY = 'reminko_pc_download_tracked_v1';

    function ru(n, one, few, many) {
        var abs = Math.abs(n) % 100;
        var last = abs % 10;
        if (abs >= 11 && abs <= 14) return many;
        if (last === 1) return one;
        if (last >= 2 && last <= 4) return few;
        return many;
    }

    function ruCount(n) {
        return ru(n, 'раз', 'раза', 'раз');
    }

    function setText(name, value) {
        var node = document.querySelector('[data-pc="' + name + '"]');
        if (node) node.textContent = String(value);
    }

    function setLabel(name, text) {
        var node = document.querySelector('[data-pc-label="' + name + '"]');
        if (node) node.textContent = text;
    }

    function openDownload(btn, note, timer) {
        btn.href = FILE;
        btn.removeAttribute('aria-disabled');
        btn.classList.remove('is-disabled');
        btn.tabIndex = 0;
        var when = document.getElementById('pcDownloadWhen');
        if (when) when.textContent = 'для Windows';
        if (note) note.textContent = 'Файл установщика для Windows.';
        if (timer) timer.hidden = true;
        loadDownloadCount();
    }

    function setCountText(count) {
        var node = document.querySelector('[data-pc-count]');
        if (node) node.textContent = String(count);
        var label = document.querySelector('[data-pc-count-label]');
        if (label) label.textContent = ruCount(count);
    }

    function showCounter() {
        var counter = document.getElementById('pcDownloadCounter');
        if (counter) counter.hidden = false;
    }

    function loadDownloadCount() {
        if (!window.supabaseClient?.rpc) return;
        window.supabaseClient.rpc('pc_installer_download_count')
            .then(function (result) {
                if (result.error) return;
                var count = parseInt(result.data, 10);
                if (!isNaN(count) && count >= 0) {
                    setCountText(count);
                    showCounter();
                }
            })
            .catch(function () {});
    }

    function trackDownload() {
        try {
            var tracked = sessionStorage.getItem(DEDUP_KEY);
            if (tracked) return;
        } catch (_) {}

        fetch(TRACK_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin'
        })
        .then(function (res) { return res.json(); })
        .then(function (data) {
            if (data && data.success && data.total != null) {
                setCountText(data.total);
                try {
                    sessionStorage.setItem(DEDUP_KEY, '1');
                } catch (_) {}
            }
        })
        .catch(function () {});
    }

    function loadMangaCount() {
        var node = document.getElementById('statMangaCount');
        if (!node) return;
        fetch('data/manga-count.json', { cache: 'no-store' })
            .then(function (response) {
                if (!response.ok) throw new Error('manga count');
                return response.json();
            })
            .then(function (data) {
                var count = parseInt(data && data.count, 10);
                if (!count) return;
                node.textContent = String(count);
            })
            .catch(function () {});
    }

    function tick() {
        var btn = document.getElementById('pcDownloadBtn');
        var note = document.getElementById('pcDownloadNote');
        var timer = document.getElementById('pcReleaseTimer');
        if (!btn) return;

        var left = OPEN_AT - Date.now();
        if (left <= 0) {
            openDownload(btn, note, timer);
            return;
        }

        var total = Math.floor(left / 1000);
        var days = Math.floor(total / 86400);
        var hours = Math.floor((total % 86400) / 3600);
        var minutes = Math.floor((total % 3600) / 60);
        var seconds = total % 60;

        setText('days', days);
        setText('hours', hours);
        setText('minutes', minutes);
        setText('seconds', seconds);
        setLabel('days', ru(days, 'день', 'дня', 'дней'));
        setLabel('hours', ru(hours, 'час', 'часа', 'часов'));
        setLabel('minutes', ru(minutes, 'минута', 'минуты', 'минут'));
        setLabel('seconds', ru(seconds, 'секунда', 'секунды', 'секунд'));
    }

    function waitPanel() {
        return document.getElementById('pcWaitPanel');
    }

    function openWaitPanel() {
        var panel = waitPanel();
        if (!panel) return;
        panel.hidden = false;
        document.body.style.overflow = 'hidden';
        var close = panel.querySelector('.pc-wait__close');
        if (close) close.focus();
    }

    function closeWaitPanel() {
        var panel = waitPanel();
        if (!panel || panel.hidden) return;
        panel.hidden = true;
        document.body.style.overflow = '';
    }

    function start() {
        var btn = document.getElementById('pcDownloadBtn');
        if (!btn) return;
        btn.addEventListener('click', function (event) {
            if (btn.getAttribute('aria-disabled') !== 'true') {
                trackDownload();
                return;
            }
            event.preventDefault();
            openWaitPanel();
        });
        var panel = waitPanel();
        if (panel) {
            panel.addEventListener('click', function (event) {
                if (event.target && event.target.closest && event.target.closest('[data-pc-wait-close]')) {
                    closeWaitPanel();
                }
            });
        }
        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape') closeWaitPanel();
        });
        tick();
        loadMangaCount();
        window.setInterval(tick, 1000);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }
})();
