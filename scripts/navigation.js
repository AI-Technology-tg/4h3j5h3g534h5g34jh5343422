// Общий компонент навигации для всех страниц
// Автоматически определяет текущую страницу и применяет активный класс

class NavigationManager {
    constructor() {
        this.currentPage = this.detectCurrentPage();
        this.basePath = this.getBasePath();
    }

    // Определение текущей страницы
    detectCurrentPage() {
        const path = window.location.pathname || '/';
        const parts = path.split('/').filter(Boolean);
        const filename = parts.length ? parts[parts.length - 1] : 'index.html';

        // /anime/<slug>/ — на уровень глубже, чем /anime/view.html
        if (
            parts[0] === 'anime' &&
            parts.length >= 2 &&
            filename !== 'view.html' &&
            filename !== 'view-4k.html'
        ) {
            return 'anime-view';
        }
        if (filename === 'index.html' || path === '/' || (path.endsWith('/') && parts.length === 0)) {
            return 'home';
        }
        if (filename.includes('anime.html')) return 'catalog';
        if (filename.includes('view.html') && path.includes('/anime/')) return 'anime-view';
        if (path.endsWith('/')) return 'home';

        return 'home';
    }

    // Корень сайта. Относительный ../ ломается на /anime/<slug>/.
    getBasePath() {
        return '/';
    }

    // Создание верхней панели
    createTopNavbar() {
        return `
            <nav class="top-navbar">
                <button class="sidebar-toggle" id="sidebarToggle" style="display: none;">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <line x1="3" y1="12" x2="21" y2="12"></line>
                        <line x1="3" y1="6" x2="21" y2="6"></line>
                        <line x1="3" y1="18" x2="21" y2="18"></line>
                    </svg>
                </button>
                <div class="top-nav-container">
                    <a href="${this.basePath}index.html" class="top-logo">
                        <img src="${this.basePath}Fons/fonG.jpg" alt="Re-Minko Logo" class="top-logo-img" width="32" height="32" decoding="async" fetchpriority="high">
                        <span class="top-logo-text">Re — Minko</span>
                    </a>
                    <div class="top-search-wrapper">
                        <div class="top-search-input-wrapper">
                            <svg class="top-search-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <circle cx="11" cy="11" r="8"></circle>
                                <path d="m21 21-4.35-4.35"></path>
                            </svg>
                            <input type="text" id="topSearchInput" class="top-search-input" placeholder="Поиск аниме..." autocomplete="off">
                        </div>
                        <div class="search-dropdown" id="searchDropdown"></div>
                    </div>
                    <span class="top-random-anime-slot" role="presentation">
                        <img
                            class="top-random-anime-btn"
                            id="topRandomAnimeBtn"
                            data-random-anime
                            src="${this.basePath}Fons/slu4ainoe.webp"
                            alt="Случайное аниме"
                            width="88"
                            height="88"
                            decoding="async"
                            role="button"
                            tabindex="0"
                            title="Случайное аниме"
                            aria-label="Случайное аниме"
                        >
                    </span>
                    <div class="top-nav-actions"></div>
                </div>
            </nav>
        `;
    }

    // Проверка, показывать ли фильтры каталога (только в каталогах)
    shouldShowCatalogFilters() {
        return this.currentPage === 'catalog' ||
               this.currentPage === 'anime-view';
    }

    // Создание боковой панели
    createSidebar() {
        const activeClass = (page) => (this.currentPage === page ? 'active' : '');

        return `
            <aside class="sidebar">
                <nav class="sidebar-nav">
                    <a href="${this.basePath}index.html" class="sidebar-link ${activeClass('home')}" data-page="home">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
                            <polyline points="9 22 9 12 15 12 15 22"></polyline>
                        </svg>
                        <span>Платформа</span>
                    </a>
                    <a href="${this.basePath}catalog/anime.html" class="sidebar-link ${activeClass('catalog')} ${activeClass('anime-view')}" data-page="catalog">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                            <line x1="9" y1="3" x2="9" y2="21"></line>
                        </svg>
                        <span>Каталог аниме</span>
                    </a>
                    <div class="sidebar-divider"></div>
                    <div class="sidebar-analytics-footer" aria-hidden="true">
                        <div class="sidebar-liveinternet-wrap">
                            <!--LiveInternet counter (скрыт, учёт через img)-->
                            <a href="https://www.liveinternet.ru/click" target="_blank" rel="noopener noreferrer" tabindex="-1">
                                <img id="licnt3A61" width="1" height="1" style="border:0"
                                    title="LiveInternet"
                                    src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAEALAAAAAABAAEAAAIBTAA7"
                                    alt="" />
                            </a>
                            <!--/LiveInternet-->
                        </div>
                        <div class="sidebar-yandex-metrika">
                            <noscript>
                                <div>
                                    <img src="https://mc.yandex.ru/watch/110777722" width="1" height="1" alt="" />
                                </div>
                            </noscript>
                        </div>
                    </div>
                </nav>
            </aside>
        `;
    }

    initTopSearch() {
        const topSearchInput = document.getElementById('topSearchInput');
        const dropdown = document.getElementById('searchDropdown');
        if (!topSearchInput || !dropdown) return;
        
        const basePath = this.basePath;
        let debounceTimer = null;
        const navScriptLoads = {};

        const loadNavScriptOnce = (file) => {
            const src = `${basePath}scripts/${file}`;
            if (navScriptLoads[src]) return navScriptLoads[src];
            navScriptLoads[src] = new Promise((resolve) => {
                const existing = document.querySelector(`script[src="${src}"]`);
                if (existing) {
                    existing.addEventListener('load', () => resolve(), { once: true });
                    existing.addEventListener('error', () => resolve(), { once: true });
                    if (existing.dataset.loaded === '1') resolve();
                    return;
                }
                const s = document.createElement('script');
                s.src = src;
                s.async = true;
                s.onload = () => {
                    s.dataset.loaded = '1';
                    resolve();
                };
                s.onerror = () => resolve();
                document.head.appendChild(s);
            });
            return navScriptLoads[src];
        };

        const performSearch = () => {
            const query = topSearchInput.value.trim();
            if (query.length < 2) {
                if (typeof showWarning === 'function') {
                    showWarning('Введите минимум 2 символа для поиска');
                }
                return;
            }
            dropdown.style.display = 'none';
            window.location.href = `${basePath}catalog/anime.html?search=${encodeURIComponent(query)}`;
        };
        
        const searchPosterFromCache = (item) => {
            if (typeof getPosterFromCacheV3 !== 'function') return null;
            const type = 'anime';
            const ph = typeof window.POSTER_PLACEHOLDER === 'string' ? window.POSTER_PLACEHOLDER : '';
            const titles = [item.titleAlt, item.title].filter(Boolean);
            for (const t of titles) {
                const key = `${type}:${String(t).toLowerCase().trim()}`;
                const u = getPosterFromCacheV3(key);
                if (u && u !== ph) return u;
            }
            return null;
        };

        const hydrateNavSearchPosters = async (dd, list) => {
            if (typeof getPosterFast !== 'function') return;
            const ph = typeof window.POSTER_PLACEHOLDER === 'string' ? window.POSTER_PLACEHOLDER : '';
            const rows = dd.querySelectorAll('.search-dropdown-item:not(.search-dropdown-footer)');
            for (let i = 0; i < rows.length && i < list.length; i++) {
                const row = rows[i];
                const item = list[i];
                const slot = row.querySelector('.search-item-poster');
                if (!slot || slot.querySelector('.search-item-poster-img')) continue;
                const title = item.titleAlt || item.title;
                if (!title) continue;
                try {
                    const url = await getPosterFast(title, 'anime');
                    if (url && url !== ph) {
                        const img = document.createElement('img');
                        img.className = 'search-item-poster-img';
                        img.alt = '';
                        img.loading = 'lazy';
                        const safeUrl =
                            typeof window.reminkoSafeImageUrl === 'function'
                                ? window.reminkoSafeImageUrl(url, '')
                                : url;
                        if (!safeUrl) continue;
                        img.src = safeUrl;
                        img.onerror = () => img.remove();
                        slot.appendChild(img);
                    }
                } catch (_) { /* ignore */ }
            }
        };

        const ensureKodikCatalogForSearch = async () => {
            if (typeof window.KodikCatalogStore?.load !== 'function') return;
            if (typeof window.KodikCatalogStore.isLoaded === 'function' && window.KodikCatalogStore.isLoaded()) {
                return;
            }
            try {
                dropdown.innerHTML = '<div class="search-dropdown-empty">Загрузка каталога…</div>';
                dropdown.style.display = 'block';
                await window.KodikCatalogStore.load();
            } catch (_) {
                /* ignore — поиск по уже загруженному */
            }
        };

        const showSuggestions = async (query) => {
            if (query.length < 2 || typeof searchAnime !== 'function') {
                dropdown.style.display = 'none';
                return;
            }

            await ensureKodikCatalogForSearch();
            
            const results = searchAnime(query).slice(0, 10);
            
            if (results.length === 0) {
                dropdown.innerHTML = '<div class="search-dropdown-empty">Ничего не найдено</div>';
                dropdown.style.display = 'block';
                return;
            }
            
            dropdown.replaceChildren();
            for (const item of results) {
                const href =
                    typeof getAnimeCleanUrl === 'function' && item && item.id != null
                        ? getAnimeCleanUrl(item)
                        : `/anime/view.html?id=${encodeURIComponent(item.id || '')}`;
                const generatedGradient =
                    typeof generateGradient === 'function' ? generateGradient(item.id) : '';
                const gradient =
                    typeof generatedGradient === 'string' &&
                    /^linear-gradient\([^;{}]+\)$/i.test(generatedGradient)
                        ? generatedGradient
                        : 'linear-gradient(135deg, #6366f1, #8b5cf6)';
                const cached = searchPosterFromCache(item);

                const link = document.createElement('a');
                link.href = href;
                link.className = 'search-dropdown-item';

                const poster = document.createElement('div');
                poster.className = 'search-item-poster';
                poster.style.background = gradient;
                const posterUrl = cached || item.posterUrl || '';
                const safePoster =
                    typeof window.reminkoSafeImageUrl === 'function'
                        ? window.reminkoSafeImageUrl(posterUrl, '')
                        : posterUrl;
                if (safePoster) {
                    const img = document.createElement('img');
                    img.className = 'search-item-poster-img';
                    img.src = safePoster;
                    img.alt = '';
                    img.loading = 'lazy';
                    img.onerror = () => img.remove();
                    poster.appendChild(img);
                }

                const info = document.createElement('div');
                info.className = 'search-item-info';
                const title = document.createElement('div');
                title.className = 'search-item-title';
                title.appendChild(document.createTextNode(String(item.title || 'Без названия')));
                const badge = document.createElement('span');
                badge.className = 'search-item-badge badge-anime';
                badge.textContent = 'Каталог';
                title.appendChild(badge);

                const meta = document.createElement('div');
                meta.className = 'search-item-meta';
                const metaParts = [];
                if (item.year) metaParts.push(String(item.year));
                if (item.type) metaParts.push(String(item.type));
                if (Array.isArray(item.genres) && item.genres.length) {
                    metaParts.push(item.genres.slice(0, 2).map(String).join(', '));
                }
                meta.textContent = metaParts.join(' · ');
                info.append(title, meta);
                link.append(poster, info);
                dropdown.appendChild(link);
            }

            const appendFooter = (href, label) => {
                const footer = document.createElement('a');
                footer.href = href;
                footer.className = 'search-dropdown-footer';
                footer.textContent = label;
                dropdown.appendChild(footer);
            };
            appendFooter(
                `${basePath}catalog/anime.html?search=${encodeURIComponent(query)}`,
                'Все в каталоге аниме'
            );
            dropdown.style.display = 'block';
            hydrateNavSearchPosters(dropdown, results);
        };
        
        topSearchInput.addEventListener('input', () => {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
                showSuggestions(topSearchInput.value.trim());
            }, 200);
        });
        
        topSearchInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                performSearch();
            }
        });
        
        topSearchInput.addEventListener('focus', () => {
            if (topSearchInput.value.trim().length >= 2) {
                showSuggestions(topSearchInput.value.trim());
            }
        });
        
        document.addEventListener('click', (e) => {
            if (!e.target.closest('.top-search-wrapper')) {
                dropdown.style.display = 'none';
            }
        });
    }

    // Загрузка жанров в боковую панель (только в каталогах)
    loadSidebarGenres() {
        if (!this.shouldShowCatalogFilters()) return;
        
        const genresContainer = document.getElementById('sidebarGenres');
        if (!genresContainer) return;
        
        if (typeof getAllGenres !== 'function') {
            console.error('getAllGenres не найдена');
            return;
        }
        
        const catalogPath = `${this.basePath}catalog/anime.html`;
        
        const adultHide =
            (typeof window !== 'undefined' && Array.isArray(window.reminkoAdultGenreLabels)
                ? window.reminkoAdultGenreLabels
                : ['Хентай', 'Эротика', 'Этти', 'Яой', 'Юри']);
        const allGenres = getAllGenres().filter((genre) => !adultHide.includes(genre));
        
        genresContainer.innerHTML = allGenres.map(genre => `
            <a href="${catalogPath}?genre=${encodeURIComponent(genre)}" class="sidebar-genre-link" data-genre="${genre}">
                <span>${genre}</span>
            </a>
        `).join('');
        
        const allGenresLink = document.createElement('a');
        allGenresLink.href = catalogPath;
        allGenresLink.className = 'sidebar-genre-link sidebar-genre-link-all';
        allGenresLink.innerHTML = '<span>Все жанры →</span>';
        genresContainer.appendChild(allGenresLink);
    }

    /** Случайное аниме — кнопка со значком в шапке рядом с поиском */
    initTopRandomAnime() {
        const buttons = Array.from(document.querySelectorAll('[data-random-anime]'));
        if (!buttons.length) return;
        const filterRandomPool = (list) => {
            if (!Array.isArray(list) || !list.length) return [];
            const adultOk =
                typeof isAdultContentEnabled === 'function' && isAdultContentEnabled();
            if (adultOk) return list;
            if (typeof filterAdultAnimeList === 'function') {
                return filterAdultAnimeList(list);
            }
            return list.filter((a) => {
                if (typeof animeHasRestrictedGenre === 'function') {
                    return !animeHasRestrictedGenre(a);
                }
                const genres = Array.isArray(a && a.genres) ? a.genres : [];
                return !genres.some((g) => {
                    const n = String(g || '').toLowerCase();
                    return (
                        n.includes('хентай') ||
                        n.includes('hentai') ||
                        n.includes('эротик') ||
                        n.includes('erotic')
                    );
                });
            });
        };
        const goRandom = (e) => {
            if (e) e.preventDefault();
            if (typeof getAllAnime !== 'function') return;
            const allAnime = filterRandomPool(getAllAnime());
            if (allAnime.length === 0) {
                if (typeof showWarning === 'function') showWarning('Аниме не найдено');
                return;
            }
            const randomAnime = allAnime[Math.floor(Math.random() * allAnime.length)];
            if (typeof openAnimePage === 'function') {
                openAnimePage(randomAnime.id, randomAnime);
            } else if (typeof navigateToAnime === 'function') {
                navigateToAnime(randomAnime);
            } else {
                sessionStorage.setItem('viewAnimeId', String(randomAnime.id));
                window.location.href = `/anime/view.html?id=${encodeURIComponent(String(randomAnime.id))}`;
            }
        };
        buttons.forEach((btn) => {
            btn.addEventListener('click', goRandom);
            btn.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    goRandom(e);
                }
            });
        });
    }

    // Инициализация защищённых ссылок.
    // Примечание: проверка авторизации выполняется на самих страницах.
    // Здесь не блокируем переход, чтобы пользователь мог увидеть дружелюбное сообщение.
    initProtectedLinks() {
        // Убрана блокировка перехода - теперь страницы сами показывают панель для неавторизованных
        // Это позволяет пользователю увидеть дружелюбное сообщение вместо модального окна
    }

    // Инициализация мобильного меню
    initMobileMenu() {
        const sidebarToggle = document.getElementById('sidebarToggle');
        const sidebar = document.querySelector('.sidebar');
        const mainLayout = document.querySelector('.main-layout');
        
        if (!sidebarToggle || !sidebar || !mainLayout) return;

        // На ≤900px sidebar является нижним scroll-tabbar, drawer больше не нужен.
        const syncLayout = () => {
            const isMobile =
                typeof window.reminkoIsMobileLayout === 'function'
                    ? window.reminkoIsMobileLayout()
                    : window.matchMedia?.('(max-width: 900px)').matches;
            sidebarToggle.style.display = 'none';
            sidebarToggle.hidden = true;
            sidebar.classList.remove('active');
            mainLayout.classList.remove('sidebar-open');
            document.body.classList.toggle('reminko-mobile-layout', !!isMobile);
            if (isMobile) {
                const activeLink = sidebar.querySelector('.sidebar-link.active');
                requestAnimationFrame(() => {
                    activeLink?.scrollIntoView({
                        block: 'nearest',
                        inline: 'center',
                        behavior: 'auto'
                    });
                });
            }
        };

        syncLayout();
        const media = window.matchMedia?.('(max-width: 900px)');
        if (media?.addEventListener) media.addEventListener('change', syncLayout);
        else window.addEventListener('resize', syncLayout, { passive: true });
    }

    /** Раньше добавлял нижний футер; ссылки перенесены в конец боковой панели (createSidebar). */
    appendLegalFooter(contentWrapper) {
        void contentWrapper;
    }

    initNavigationPrefetch() {
        if (typeof document === 'undefined') return;
        const links = document.querySelectorAll('.sidebar a[href], .top-navbar a[href]');
        links.forEach((a) => {
            if (a.dataset.reminkoPrefetchBound === '1') return;
            a.dataset.reminkoPrefetchBound = '1';
            const warm = () => {
                const href = a.getAttribute('href');
                if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;
                const link = document.createElement('link');
                link.rel = 'prefetch';
                link.as = 'document';
                link.href = href;
                document.head.appendChild(link);
                a.removeEventListener('mouseenter', warm);
                a.removeEventListener('focus', warm);
            };
            a.addEventListener('mouseenter', warm, { passive: true });
            a.addEventListener('focus', warm, { passive: true });
        });
    }

    initLiveInternetCounter() {
        const img = document.getElementById('licnt3A61');
        if (!img || img.dataset.reminkoLiHit === '1') return;
        img.dataset.reminkoLiHit = '1';
        try {
            const s = typeof screen !== 'undefined' ? screen : null;
            const scr =
                s && s.width
                    ? ';s' +
                      s.width +
                      '*' +
                      s.height +
                      '*' +
                      (s.colorDepth || s.pixelDepth || '')
                    : '';
            img.src =
                'https://counter.yadro.ru/hit?t26.8;r' +
                escape(document.referrer || '') +
                scr +
                ';u' +
                escape(document.URL || '') +
                ';h' +
                escape(String(document.title || '').substring(0, 150)) +
                ';' +
                Math.random();
        } catch (_) {
            /* ignore */
        }
    }

    /** Яндекс.Метрика — без видимого виджета на сайте */
    initYandexMetrika() {
        if (window.__reminkoYandexMetrikaInit) return;
        window.__reminkoYandexMetrikaInit = true;

        const counterId = 110777722;
        const tagUrl = `https://mc.yandex.ru/metrika/tag.js?id=${counterId}`;

        const boot = () => {
            try {
                for (let j = 0; j < document.scripts.length; j++) {
                    if (document.scripts[j].src === tagUrl) return;
                }
                window.ym =
                    window.ym ||
                    function () {
                        (window.ym.a = window.ym.a || []).push(arguments);
                    };
                window.ym.l = Date.now();
                const s = document.createElement('script');
                s.async = true;
                s.src = tagUrl;
                document.head.appendChild(s);
                window.ym(counterId, 'init', {
                    clickmap: true,
                    trackLinks: true,
                    accurateTrackBounce: true,
                    webvisor: true,
                    ecommerce: 'dataLayer'
                });
            } catch (_) {
                /* ignore */
            }
        };

        if (window.ReminkoBoot && typeof window.ReminkoBoot.lateIdle === 'function') {
            window.ReminkoBoot.lateIdle(boot, 6000);
        } else if ('requestIdleCallback' in window) {
            setTimeout(() => requestIdleCallback(boot, { timeout: 2500 }), 6000);
        } else {
            setTimeout(boot, 6000);
        }
    }

    initSiteOnlineWidget() {}

    /** Общая инициализация после вставки/обновления шапки и сайдбара */
    finishNavigationInit(preservedMain) {
        this.initTopSearch();
        this.initTopRandomAnime();
        this.initMobileMenu();
        this.initNavigationPrefetch();
        this.initProtectedLinks();
        this.initDisabledNavLinks();
        const initLateCounters = () => {
            this.initLiveInternetCounter();
        };
        if (window.ReminkoBoot && typeof window.ReminkoBoot.lateIdle === 'function') {
            window.ReminkoBoot.lateIdle(initLateCounters, 5000);
        } else {
            setTimeout(initLateCounters, 5000);
        }
        this.initYandexMetrika();

        // Обработчики делегированы document; тяжёлый DOM модалок создаётся
        // только при первом реальном открытии.
        this.initModalHandlers();
        document.body.classList.add('reminko-ui-ready');

        if (typeof window.reminkoApplySidebarMaintenanceLocks === 'function') {
            window.reminkoApplySidebarMaintenanceLocks();
        }
        try {
            window.dispatchEvent(
                new CustomEvent('reminko:navigation-applied', {
                    detail: { preservedMain: !!preservedMain }
                })
            );
        } catch (e) {
            /* ignore */
        }
    }

    initDisabledNavLinks() {
        document.querySelectorAll('[data-reminko-disabled-link="true"]').forEach((link) => {
            if (link.dataset.reminkoDisabledBound === '1') return;
            link.dataset.reminkoDisabledBound = '1';
            link.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
            });
        });
    }

    /** Только шапка и сайдбар — без пересборки main через innerHTML (нет «второй перезагрузки») */
    refreshNavigationChromeOnly() {
        const oldNav = document.querySelector('.navbar:not(.top-navbar)');
        if (oldNav) oldNav.remove();

        const existingTopNav = document.querySelector('.top-navbar');
        if (existingTopNav) existingTopNav.remove();
        document.body.insertAdjacentHTML('afterbegin', this.createTopNavbar());

        const existingSidebar = document.querySelector('.sidebar');
        if (existingSidebar) {
            const tempDiv = document.createElement('div');
            tempDiv.innerHTML = this.createSidebar();
            const newSidebar = tempDiv.querySelector('.sidebar');
            if (newSidebar) existingSidebar.replaceWith(newSidebar);
        }

        this.finishNavigationInit(true);
    }

    // Применить навигацию к странице
    applyNavigation(skipSidebar = false) {
        // Проверяем, нужно ли применять навигацию (исключения)
        const path = window.location.pathname;
        const skipPages = ['reset-password.html', 'payment-success.html'];
        const shouldSkip = skipPages.some(page => path.includes(page));
        
        if (shouldSkip) {
            document.body.classList.add('reminko-ui-ready');
            return;
        }

        const existingLayout = document.querySelector('.main-layout');
        const existingSidebar = document.querySelector('.sidebar');
        const existingMain =
            existingLayout &&
            (existingLayout.querySelector('.main-content-wrapper') || existingLayout.querySelector('main'));

        /** Контент main не трогаем — только шапка и сайдбар (без innerHTML-клона, нет «второй перезагрузки»). */
        if (!skipSidebar && existingLayout && existingMain) {
            const oldNav = document.querySelector('.navbar:not(.top-navbar)');
            if (oldNav) oldNav.remove();

            const existingTopNav = document.querySelector('.top-navbar');
            if (existingTopNav) existingTopNav.remove();
            document.body.insertAdjacentHTML('afterbegin', this.createTopNavbar());

            const tempDiv = document.createElement('div');
            tempDiv.innerHTML = this.createSidebar();
            const newSidebar = tempDiv.querySelector('.sidebar');
            if (newSidebar) {
                if (existingSidebar) {
                    existingSidebar.replaceWith(newSidebar);
                } else {
                    existingLayout.insertBefore(newSidebar, existingMain);
                }
            }

            document.body.dataset.reminkoNavApplied = '1';
            this.finishNavigationInit(true);
            return;
        }

        if (
            !skipSidebar &&
            document.body.dataset.reminkoNavApplied === '1' &&
            existingLayout &&
            existingSidebar &&
            existingMain
        ) {
            this.refreshNavigationChromeOnly();
            return;
        }
        
        // Удаляем старую навигацию если есть
        const oldNav = document.querySelector('.navbar:not(.top-navbar)');
        if (oldNav) {
            oldNav.remove();
        }
        
        // ВСЕГДА заменяем верхнюю панель для единообразия
        const body = document.body;
        const existingTopNav = document.querySelector('.top-navbar');
        if (existingTopNav) {
            existingTopNav.remove();
        }
        body.insertAdjacentHTML('afterbegin', this.createTopNavbar());
        
        // ВСЕГДА заменяем боковую панель и обертку (если не пропущена)
        if (!skipSidebar) {
            const layoutNode = document.querySelector('.main-layout');
            const sidebarNode = document.querySelector('.sidebar');
            
            // Сохраняем контент перед заменой
            let mainContent = null;
            if (layoutNode) {
                mainContent = layoutNode.querySelector('.main-content-wrapper') || layoutNode.querySelector('main');
                if (!mainContent && layoutNode.children.length > 1) {
                    // Если есть sidebar, берем следующий элемент
                    const sidebarIndex = Array.from(layoutNode.children).findIndex(child => child.classList.contains('sidebar'));
                    if (sidebarIndex >= 0 && layoutNode.children[sidebarIndex + 1]) {
                        mainContent = layoutNode.children[sidebarIndex + 1];
                    }
                }
            } else {
                mainContent = document.querySelector('main.main-content') || document.querySelector('main');
            }
            
            // ВСЕГДА создаем новую навигацию из createSidebar()
            const newSidebarHTML = this.createSidebar();
            
            if (layoutNode && mainContent) {
                // Сохраняем содержимое
                const contentHTML = mainContent.innerHTML;
                const contentClasses = mainContent.className;
                const contentId = mainContent.id;
                
                // Полностью заменяем layout новым
                const wrapper = document.createElement('div');
                wrapper.className = 'main-layout';
                wrapper.innerHTML = newSidebarHTML;
                
                // Создаем обертку для контента
                const contentWrapper = document.createElement('main');
                contentWrapper.className = 'main-content-wrapper';
                if (contentClasses) {
                    const classList = contentClasses.split(' ').filter(c => c && c !== 'main-content-wrapper');
                    contentWrapper.className = 'main-content-wrapper ' + classList.join(' ');
                }
                if (contentId) {
                    contentWrapper.id = contentId;
                }
                contentWrapper.innerHTML = contentHTML;
                
                // Добавляем контент в wrapper
                this.appendLegalFooter(contentWrapper);
                wrapper.appendChild(contentWrapper);
                
                // Заменяем старую структуру
                layoutNode.replaceWith(wrapper);
            } else if (layoutNode && sidebarNode) {
                // Если есть layout но нет mainContent - заменяем только sidebar
                const tempDiv = document.createElement('div');
                tempDiv.innerHTML = newSidebarHTML;
                const newSidebar = tempDiv.querySelector('.sidebar');
                if (newSidebar) {
                    sidebarNode.replaceWith(newSidebar);
                }
            } else if (mainContent) {
                // Если нет layout но есть mainContent
                const contentHTML = mainContent.innerHTML;
                const contentClasses = mainContent.className;
                const contentId = mainContent.id;
                
                const wrapper = document.createElement('div');
                wrapper.className = 'main-layout';
                wrapper.innerHTML = newSidebarHTML;
                
                const contentWrapper = document.createElement('main');
                contentWrapper.className = 'main-content-wrapper';
                if (contentClasses) {
                    const classList = contentClasses.split(' ').filter(c => c && c !== 'main-content-wrapper');
                    contentWrapper.className = 'main-content-wrapper ' + classList.join(' ');
                }
                if (contentId) {
                    contentWrapper.id = contentId;
                }
                contentWrapper.innerHTML = contentHTML;
                
                this.appendLegalFooter(contentWrapper);
                wrapper.appendChild(contentWrapper);
                mainContent.replaceWith(wrapper);
            } else {
                // Если нет ничего - создаем структуру с нуля
                const wrapper = document.createElement('div');
                wrapper.className = 'main-layout';
                wrapper.innerHTML = newSidebarHTML;
                
                const contentWrapper = document.createElement('main');
                contentWrapper.className = 'main-content-wrapper';
                this.appendLegalFooter(contentWrapper);
                wrapper.appendChild(contentWrapper);
                
                body.appendChild(wrapper);
            }
        }

        document.body.dataset.reminkoNavApplied = '1';
        this.finishNavigationInit();
    }
    
    async updateAuthLinks() { /* auth removed */ }

    updateNotificationBadge() {}

    initNotifications() {}

    // Убедиться, что модальные окна есть на странице
    ensureModalsExist() { /* auth modals removed */ }

    initModalHandlers() { /* auth modals removed */ }

}

/**
 * Бейдж непрочитанных ЛС у «Сообщения». У #dmBadge класс .hidden с !important — снимаем при показе.
 */
window.reminkoUpdateDmBadge = function reminkoUpdateDmBadge() {
    if (typeof DirectMessagesService === 'undefined' || typeof DirectMessagesService.getTotalUnread !== 'function') {
        return;
    }
    DirectMessagesService.getTotalUnread()
        .then((count) => {
            const dmBadge = document.getElementById('dmBadge');
            if (!dmBadge) return;
            if (count > 0) {
                dmBadge.textContent = count > 99 ? '99+' : String(count);
                dmBadge.classList.remove('hidden');
                dmBadge.style.display = 'flex';
            } else {
                dmBadge.classList.add('hidden');
                dmBadge.style.display = 'none';
            }
        })
        .catch(() => {});
};

// Глобальный экземпляр
window.navigationManager = new NavigationManager();
