// Re-Minko public site helpers (auth removed)

(function reminkoPurgeSocialIconLsCacheOnce() {
    try {
        for (let i = localStorage.length - 1; i >= 0; i--) {
            const key = localStorage.key(i);
            if (key && key.startsWith('reminko_social_icon_v1:')) {
                localStorage.removeItem(key);
            }
        }
    } catch (_) {
        /* ignore */
    }
})();

window.__reminkoMainScriptLoaded = true;

// Loading overlay removed — keep no-op stubs for callers.
window.showLoading = function showLoading() {};
window.hideLoading = function hideLoading() {
    try {
        document.body && document.body.classList.add('reminko-content-revealed');
    } catch (_) {
        /* ignore */
    }
};

document.addEventListener('DOMContentLoaded', () => {
    window.hideLoading();
    const sidebarToggle = document.getElementById('sidebarToggle');
    const sidebar = document.querySelector('.sidebar');
    const mainLayout = document.querySelector('.main-layout');

    if (sidebarToggle) {
        const checkMobile = () => {
            if (window.innerWidth <= 768) {
                sidebarToggle.style.display = 'flex';
            } else {
                sidebarToggle.style.display = 'none';
                if (sidebar) sidebar.classList.remove('active');
                if (mainLayout) mainLayout.classList.remove('sidebar-open');
            }
        };

        checkMobile();
        window.addEventListener('resize', checkMobile);

        if (sidebar && mainLayout) {
            sidebarToggle.addEventListener('click', () => {
                sidebar.classList.toggle('active');
                mainLayout.classList.toggle('sidebar-open');
            });

            mainLayout.addEventListener('click', (e) => {
                if (
                    window.innerWidth <= 768 &&
                    sidebar.classList.contains('active') &&
                    !sidebar.contains(e.target) &&
                    !sidebarToggle.contains(e.target)
                ) {
                    sidebar.classList.remove('active');
                    mainLayout.classList.remove('sidebar-open');
                }
            });
        }
    }
});
