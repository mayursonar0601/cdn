/*!
 * Ourlib – New Arrivals 3D ring carousel for Koha OPAC
 * Version: 1.3.3
 *
 * USAGE (per library)
 * -------------------
 * 1) Put this where you want the carousel (News block / HTML customization):
 *
 *    <div id="ourlib-new-arrivals"
 *         data-branches-report="34"
 *         data-arrivals-report="35"></div>
 *
 *    Optional: data-brand="#b71c1c"  data-title="New Arrivals"
 *              data-max="30"         data-autoplay="3000"
 *              data-lift="1"   (ring height: 0.6 flatter ... 1.4 taller, default 1)
 *              data-size="150" (front cover width in px)
 *
 * 2) Load the script right below the div:
 *
 *    <script src="https://mayursonar0601.github.io/cdn/new_arrival_carrousel.js?v=4"></script>
 *
 * Only data-arrivals-report is required.
 *
 * MODE A - report takes the library code as its SQL parameter (your query with
 *          WHERE i.homebranch = <<Library Code>>). Where do the tabs come from?
 *     data-branches="BVC,CDT,CDTL"   fixed list of library codes   (simplest)
 *     data-branches="auto"           read from /api/v1/public/libraries
 *     data-branches-report="34"      small report: SELECT branchcode FROM branches
 *     (none of these)                -> treated as MODE B
 *
 * MODE B - ONE report with NO parameter that returns a branchcode column:
 *     biblionumber, title, isbn, imagenumber (optional), branchcode,
 *     branchname (optional, shown as tooltip on the tab)
 *     tabs are built from the branch codes found in the rows.
 *
 * In every mode the tabs are hidden when there is only one library.
 */
(function () {
    "use strict";

    if (window.__ourlibNewArrivalsLoaded) return;
    window.__ourlibNewArrivalsLoaded = true;

    /* ---------- Config ---------- */

    const USER = window.OURLIB_NA || {};

    const CONFIG = {
        container: USER.container || "#ourlib-new-arrivals",
        api: "/cgi-bin/koha/svc/report",
        reports: {
            branches: USER.branchesReport || null,
            newArrivals: USER.arrivalsReport || null
        },
        maxBooks: USER.max || 30,
        autoplayMs: USER.autoplay != null ? USER.autoplay : 3000,
        noCover: USER.noCover || "https://erp.ourlib.in/files/no-cover-image.png",
        brand: USER.brand || "#dc3545",
        title: USER.title || "New Arrivals",
        lift: USER.lift || 1,
        size: USER.size || 0,
        branches: USER.branches || ""
    };

    /* Values written on the container (data-*) win over window.OURLIB_NA */
    function readDataAttributes(root) {
        const d = root.dataset;

        if (d.branchesReport) CONFIG.reports.branches = d.branchesReport;
        if (d.arrivalsReport) CONFIG.reports.newArrivals = d.arrivalsReport;
        if (d.brand) CONFIG.brand = d.brand;
        if (d.title) CONFIG.title = d.title;
        if (d.max && !isNaN(+d.max)) CONFIG.maxBooks = +d.max;
        if (d.autoplay && !isNaN(+d.autoplay)) CONFIG.autoplayMs = +d.autoplay;
        if (d.lift && !isNaN(+d.lift)) CONFIG.lift = +d.lift;
        if (d.size && !isNaN(+d.size)) CONFIG.size = +d.size;
        if (d.branches) CONFIG.branches = d.branches;
    }

    const MIN = 60 * 1000;
    const HOUR = 60 * MIN;
    const REPORT_FRESH = 10 * MIN;
    const REPORT_MAX_STALE = 24 * HOUR;
    const REPORT_PREFIX = "ourlib_na_report_v1_";

    const LOAD_TIMEOUT = 8000;               // ms per cover source
    const MIN_IMAGE_SIZE = 10;               // rejects Amazon's 1x1 placeholder
    const COVER_TTL = 7 * 24 * HOUR;         // real covers: 7 days
    const NO_COVER_TTL = 30 * MIN;           // "no image": retry after 30 min
    const DB_NAME = "ourlib_na_cover_db";
    const DB_STORE = "covers";


    /* ---------- Utilities ---------- */

    const esc = (value) =>
        String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
        }[c]));

    const storage = {
        get(key) {
            try { return JSON.parse(localStorage.getItem(key)); }
            catch (e) { return null; }
        },
        set(key, value) {
            try { localStorage.setItem(key, JSON.stringify(value)); }
            catch (e) { console.warn("Storage write failed:", e); }
        },
        remove(key) {
            try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
        }
    };

    /* Picks white or dark text depending on how light the brand color is */
    function textOn(color) {
        let h = String(color || "").trim().replace(/^#/, "");

        if (h.length === 3) h = h.split("").map((c) => c + c).join("");
        if (!/^[0-9a-f]{6}$/i.test(h)) return "#fff";

        const n = parseInt(h, 16);
        const r = (n >> 16) & 255;
        const g = (n >> 8) & 255;
        const b = n & 255;

        return (r * 299 + g * 587 + b * 114) / 1000 > 160 ? "#212529" : "#fff";
    }


    /* ---------- Report data (stale-while-revalidate) ---------- */

    const pending = {};

    function normalizeRow(row) {
        if (!row || typeof row !== "object" || Array.isArray(row)) return row;

        const out = {};
        Object.keys(row).forEach((key) => {
            out[key.toLowerCase().trim().replace(/\s+/g, "_")] = row[key];
        });
        return out;
    }

    function fetchReport(id, param, key) {
        if (pending[key]) return pending[key];

        let url = `${CONFIG.api}?id=${encodeURIComponent(id)}&annotated=1&limit=1000`;
        if (param) url += `&sql_params=${encodeURIComponent(param)}`;

        pending[key] = fetch(url, {
            credentials: "same-origin",
            headers: { Accept: "application/json" }
        })
            .then((response) => {
                if (!response.ok) throw new Error(`Report ${id}: HTTP ${response.status}`);
                return response.json();
            })
            .then((data) => {
                const rows = (Array.isArray(data) ? data : (data && data.rows) || [])
                    .map(normalizeRow);

                if (rows.length) storage.set(key, { t: Date.now(), rows });
                return rows;
            })
            .finally(() => { delete pending[key]; });

        return pending[key];
    }

    async function getReport(id, param) {
        const key = `${REPORT_PREFIX}${id}_${param || "all"}`;
        const cached = storage.get(key);

        if (cached && Array.isArray(cached.rows) && Date.now() - cached.t < REPORT_MAX_STALE) {
            if (Date.now() - cached.t >= REPORT_FRESH) {
                fetchReport(id, param, key)
                    .catch((e) => console.warn("Background refresh failed:", e));
            }
            return cached.rows;
        }

        storage.remove(key);
        return fetchReport(id, param, key);
    }


    /* ---------- Book cover helpers ---------- */

    function cleanISBN(value) {
        return value
            ? String(value).trim().split(/[\s;,|]+/)[0].replace(/[^0-9Xx]/g, "")
            : "";
    }

    function getISBN10(value) {
        const isbn = cleanISBN(value);

        if (isbn.length === 10) return isbn;
        if (isbn.length !== 13 || isbn.slice(0, 3) !== "978") return "";

        const base = isbn.slice(3, 12);
        let sum = 0;
        for (let i = 0; i < 9; i++) sum += parseInt(base[i], 10) * (10 - i);

        const check = 11 - (sum % 11);
        return base + (check === 10 ? "X" : check === 11 ? "0" : check);
    }

    const openLibraryUrl = (isbn) =>
        "https://covers.openlibrary.org/isbn/" +
        encodeURIComponent(isbn) +
        "-M.jpg?default=false";

    const amazonUrl = (isbn10) =>
        "https://images-na.ssl-images-amazon.com/images/P/" +
        encodeURIComponent(isbn10) +
        ".01.LZZZZZZZ.jpg";

    function coverSources(book) {
        const sources = [];
        const isbn = cleanISBN(book.isbn || "");
        const isbn10 = getISBN10(isbn);

        if (book.imagenumber) {
            sources.push(
                "/cgi-bin/koha/opac-image.pl?thumbnail=1&imagenumber=" +
                encodeURIComponent(book.imagenumber)
            );
        }
        if (isbn) sources.push(openLibraryUrl(isbn));
        if (isbn10) sources.push(amazonUrl(isbn10));

        return sources;
    }


    /* ---------- Book cover cache (IndexedDB) + loader ---------- */

    const coverCache = {};     // key -> blob: URL (instant) or remote URL
    const coverPending = {};
    const keepAlive = [];

    new Image().src = CONFIG.noCover;      // preload the placeholder

    /* IndexedDB stores the actual image bytes */
    const coverDbPromise = new Promise((resolve) => {
        try {
            const req = indexedDB.open(DB_NAME, 1);

            req.onupgradeneeded = () => {
                req.result.createObjectStore(DB_STORE, { keyPath: "key" });
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
            req.onblocked = () => resolve(null);
        } catch (error) {
            resolve(null);
        }
    });

    /* Load every stored cover into memory before the first render */
    const coverReady = coverDbPromise.then((db) => {
        if (!db) return;

        return new Promise((resolve) => {
            try {
                const tx = db.transaction(DB_STORE, "readonly");
                const req = tx.objectStore(DB_STORE).getAll();

                req.onsuccess = () => {
                    const now = Date.now();
                    const stale = [];

                    (req.result || []).forEach((rec) => {
                        const ttl = rec.url === CONFIG.noCover ? NO_COVER_TTL : COVER_TTL;

                        if (now - rec.t >= ttl) {
                            stale.push(rec.key);
                            return;
                        }

                        if (rec.blob) coverCache[rec.key] = URL.createObjectURL(rec.blob);
                        else if (rec.url) coverCache[rec.key] = rec.url;
                    });

                    if (stale.length) {
                        try {
                            const store = db.transaction(DB_STORE, "readwrite")
                                .objectStore(DB_STORE);
                            stale.forEach((k) => store.delete(k));
                        } catch (error) { /* ignore */ }
                    }
                    resolve();
                };
                req.onerror = () => resolve();
            } catch (error) {
                resolve();
            }
        });
    });

    function saveCover(key, url, blob) {
        coverDbPromise.then((db) => {
            if (!db) return;

            try {
                db.transaction(DB_STORE, "readwrite")
                    .objectStore(DB_STORE)
                    .put({ key, url, blob: blob || null, t: Date.now() });
            } catch (error) {
                console.warn("Cover cache write:", error);
            }
        });
    }

    /* Test one URL offscreen; resolves true only for a real image */
    function probe(src) {
        return new Promise((resolve) => {
            const test = new Image();
            let finished = false;

            const end = (ok) => {
                if (finished) return;

                finished = true;
                clearTimeout(timer);
                test.onload = test.onerror = null;
                resolve(ok);
            };

            const timer = setTimeout(() => end(false), LOAD_TIMEOUT);

            test.onload = () => {
                const ok =
                    test.naturalWidth > MIN_IMAGE_SIZE &&
                    test.naturalHeight > MIN_IMAGE_SIZE;

                if (ok) keepAlive.push(test);
                end(ok);
            };
            test.onerror = () => end(false);
            test.src = src;
        });
    }

    /* Download the image bytes (needs CORS); null if not a real image */
    async function fetchBlob(src) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), LOAD_TIMEOUT);

        try {
            const response = await fetch(src, {
                mode: "cors",
                credentials: src.charAt(0) === "/" ? "same-origin" : "omit",
                signal: controller.signal
            });

            if (!response.ok) return null;

            const blob = await response.blob();
            if (!/^image\//.test(blob.type)) return null;

            const bitmap = await createImageBitmap(blob);
            const ok = bitmap.width > MIN_IMAGE_SIZE && bitmap.height > MIN_IMAGE_SIZE;

            if (bitmap.close) bitmap.close();
            return ok ? blob : null;
        } finally {
            clearTimeout(timer);
        }
    }

    /* Try one source: store real bytes if possible, else just verify the URL */
    async function tryCover(src) {
        try {
            const blob = await fetchBlob(src);
            return blob ? { url: src, blob } : null;
        } catch (error) {
            /* CORS blocked (e.g. Amazon): fall back to offscreen probe */
            return (await probe(src)) ? { url: src, blob: null } : null;
        }
    }

    /* Google Books: used only when every other source fails */
    function googleCoverUrl(isbn) {
        const url = "https://www.googleapis.com/books/v1/volumes?maxResults=1" +
            "&fields=items(volumeInfo/imageLinks)&q=isbn:" + encodeURIComponent(isbn);

        return fetch(url)
            .then((response) => (response.ok ? response.json() : null))
            .then((data) => {
                const item = data && data.items && data.items[0];
                const links = item && item.volumeInfo && item.volumeInfo.imageLinks;
                const src = links && (links.thumbnail || links.smallThumbnail);

                return src ? src.replace(/^http:/, "https:").replace("&edge=curl", "") : null;
            })
            .catch(() => null);
    }

    function resolveCover(book, key) {
        if (coverCache[key]) return Promise.resolve(coverCache[key]);

        if (!coverPending[key]) {
            coverPending[key] = (async function () {
                const results = await Promise.all(coverSources(book).map(tryCover));

                /* Keep source priority order */
                let hit = results.find(Boolean);

                if (!hit) {
                    const isbn = cleanISBN(book.isbn || "");
                    const google = isbn ? await googleCoverUrl(isbn) : null;

                    hit = google ? await tryCover(google) : null;
                }

                if (!hit) {
                    saveCover(key, CONFIG.noCover, null);
                    return CONFIG.noCover;
                }

                saveCover(key, hit.url, hit.blob);
                return hit.blob ? URL.createObjectURL(hit.blob) : hit.url;
            })().then((url) => {
                coverCache[key] = url;
                delete coverPending[key];
                return url;
            });
        }

        return coverPending[key];
    }

    function paintCover(wrap, url) {
        const img = wrap.querySelector("img");
        const done = () => wrap.classList.add("is-loaded");

        /* Local bytes: no fade, paints immediately */
        if (url.indexOf("blob:") === 0) wrap.classList.add("instant");

        img.onload = img.onerror = done;
        img.src = url;
        if (img.complete && img.naturalWidth > 0) done();
    }

    function loadCover(wrap, book) {
        const key = String(book.biblionumber);

        coverReady
            .then(() => resolveCover(book, key))
            .then((url) => paintCover(wrap, url));
    }


    /* ---------- Styles (no Bootstrap dependency) ---------- */

    function injectStyles() {
        if (document.getElementById("ourlib-na-styles")) return;

        const style = document.createElement("style");
        style.id = "ourlib-na-styles";
        style.textContent = `
            .ourlib-na {
                --na-w: 150px;
                --na-brand: #dc3545;
                --na-brand-text: #fff;
                padding: 1.25rem 0 1rem;
                border-radius: 1rem;
                background: radial-gradient(120% 100% at 50% 0%, #fff 0%, #e9ecef 100%);
                overflow: hidden;
                text-align: center;
                box-sizing: border-box;
            }
            .ourlib-na *, .ourlib-na *::before, .ourlib-na *::after { box-sizing: border-box; }
            .ourlib-na__title {
                margin: 0 0 .75rem;
                font-size: 1.6rem;
                font-style: italic;
                font-weight: 700;
                color: var(--na-brand);
            }
            .ourlib-na__tabs {
                display: flex;
                flex-wrap: wrap;
                gap: .5rem;
                justify-content: center;
                padding: 0 1rem;
            }
            .ourlib-na__tabs[hidden] { display: none; }
            .ourlib-na__tab {
                padding: .2rem .85rem;
                border: 1px solid var(--na-brand);
                border-radius: 50rem;
                background: transparent;
                color: var(--na-brand);
                font-size: .85rem;
                line-height: 1.5;
                cursor: pointer;
                transition: background .15s, color .15s;
            }
            .ourlib-na__tab:hover { background: var(--na-brand); color: var(--na-brand-text); opacity: .85; }
            .ourlib-na__tab.is-on { background: var(--na-brand); color: var(--na-brand-text); opacity: 1; }
            .ourlib-na__stage {
                position: relative;
                min-height: 200px;
                overflow: hidden;
                cursor: grab;
                touch-action: pan-y;
                user-select: none;
            }
            .ourlib-na__stage.is-dragging { cursor: grabbing; }
            .ourlib-na__track { position: absolute; inset: 0; }
            .ourlib-na__item {
                position: absolute;
                left: 50%;
                bottom: 28px;
                display: block;
                width: var(--na-w);
                height: calc(var(--na-w) * 1.5);
                margin-left: calc(var(--na-w) / -2);
                transform-origin: 50% 100%;
                will-change: transform;
            }
            .ourlib-na__cover {
                position: relative;
                width: 100%;
                height: 100%;
                border-radius: .4rem;
                overflow: hidden;
                background: #f1f1f1;
                box-shadow: 0 10px 24px rgba(0, 0, 0, .25);
                -webkit-box-reflect: below 2px linear-gradient(transparent 62%, rgba(0, 0, 0, .3));
            }
            .ourlib-na__cover img {
                display: block;
                width: 100%;
                height: 100%;
                object-fit: cover;
                opacity: 0;
                transition: opacity .25s;
                pointer-events: none;
            }
            .ourlib-na__cover.instant img { transition: none; }
            .ourlib-na__cover.is-loaded img { opacity: 1; }
            .ourlib-na__cover.is-loaded .ourlib-na__spin { display: none; }
            .ourlib-na__spin {
                position: absolute;
                top: 50%;
                left: 50%;
                width: 1.25rem;
                height: 1.25rem;
                margin: -.625rem 0 0 -.625rem;
                border: 2px solid var(--na-brand);
                border-right-color: transparent;
                border-radius: 50%;
                animation: ourlib-na-spin .75s linear infinite;
            }
            @keyframes ourlib-na-spin { to { transform: rotate(360deg); } }
            .ourlib-na__btn {
                position: absolute;
                top: 50%;
                z-index: 1000;
                width: 2.5rem;
                height: 2.5rem;
                padding: 0;
                margin-top: -1.25rem;
                border: 0;
                border-radius: 50%;
                background: #fff;
                color: var(--na-brand);
                font-size: 1rem;
                line-height: 1;
                box-shadow: 0 .25rem .75rem rgba(0, 0, 0, .2);
                cursor: pointer;
            }
            .ourlib-na__btn:hover { background: var(--na-brand); color: var(--na-brand-text); }
            .ourlib-na__btn--prev { left: .75rem; }
            .ourlib-na__btn--next { right: .75rem; }
            .ourlib-na__caption {
                min-height: 1.5em;
                padding: 0 3.5rem;
                font-weight: 600;
            }
            .ourlib-na__msg {
                position: absolute;
                inset: 0;
                display: flex;
                align-items: center;
                justify-content: center;
                color: #6c757d;
            }
            @media (max-width: 576px) {
                .ourlib-na { --na-w: 110px; }
                .ourlib-na__title { font-size: 1.3rem; }
                .ourlib-na__btn { display: none; }
            }
        `;
        document.head.appendChild(style);
    }


    /* ---------- Carousel ---------- */

    function mount(root) {
        root.innerHTML = `
            <section class="ourlib-na" aria-label="${esc(CONFIG.title)}">
                <h2 class="ourlib-na__title">${esc(CONFIG.title)}</h2>
                <div class="ourlib-na__tabs" role="tablist" hidden></div>
                <div class="ourlib-na__stage" tabindex="0">
                    <button type="button" class="ourlib-na__btn ourlib-na__btn--prev" aria-label="Previous">&#10094;</button>
                    <div class="ourlib-na__track"></div>
                    <button type="button" class="ourlib-na__btn ourlib-na__btn--next" aria-label="Next">&#10095;</button>
                </div>
                <div class="ourlib-na__caption" aria-live="polite"></div>
            </section>
        `;

        const q = (selector) => root.querySelector(selector);
        const section = q(".ourlib-na");

        section.style.setProperty("--na-brand", CONFIG.brand);
        section.style.setProperty("--na-brand-text", textOn(CONFIG.brand));
        if (CONFIG.size) section.style.setProperty("--na-w", CONFIG.size + "px");

        return {
            tabs: q(".ourlib-na__tabs"),
            stage: q(".ourlib-na__stage"),
            track: q(".ourlib-na__track"),
            caption: q(".ourlib-na__caption"),
            prev: q(".ourlib-na__btn--prev"),
            next: q(".ourlib-na__btn--next")
        };
    }

    function itemHTML(book, index) {
        return `
            <a class="ourlib-na__item" data-i="${index}"
               href="/cgi-bin/koha/opac-detail.pl?biblionumber=${encodeURIComponent(book.biblionumber)}"
               title="${esc(book.title)}">
                <div class="ourlib-na__cover">
                    <div class="ourlib-na__spin" role="status"></div>
                    <img alt="${esc(book.title)}">
                </div>
            </a>`;
    }

    function init(root) {
        const ui = mount(root);
        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

        let books = [];
        let items = [];
        let pos = 0;               // animated position (float)
        let target = 0;            // where the ring is heading (keeps counting)
        let rx = 0;                // horizontal radius of the ring
        let ry = 0;                // how far back covers rise
        let frame = 0;
        let timer = null;
        let requestId = 0;
        let allRows = null;        // single-report mode: every row, filtered per tab

        const count = () => books.length;
        const current = () => ((Math.round(target) % count()) + count()) % count();

        /* Places every cover on the ellipse for the given position */
        function draw() {
            const step = (Math.PI * 2) / count();

            items.forEach((item, i) => {
                const angle = (i - pos) * step;
                const depth = (Math.cos(angle) + 1) / 2;       // 1 = front, 0 = back
                const x = Math.sin(angle) * rx;
                const y = -(1 - depth) * ry;
                const scale = 0.62 + 0.38 * depth;      // back covers stay big, not tiny

                item.style.transform =
                    `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${scale.toFixed(3)})`;
                item.style.zIndex = Math.round(depth * 100);
                item.style.filter = `brightness(${(0.8 + 0.2 * depth).toFixed(2)})`;
            });
        }

        function layout() {
            if (!count()) return;

            const width = items[0].offsetWidth;

            /* ring width follows the number of covers, so spacing stays tight:
               few books -> narrower ring, many books -> wider (up to the stage) */
            const fit = ui.stage.clientWidth / 2 - width * 0.4;
            rx = Math.max(width, Math.min(fit, 560, width * 0.2 * count()));
            const coverH = width * 1.5;

            /* back covers rise just above the front row, slightly overlapping it */
            ry = Math.round(width * 1.3 * CONFIG.lift);
            ui.stage.style.height =
                `${Math.round(28 + Math.max(coverH, ry + coverH * 0.62) + 10)}px`;

            draw();
        }

        function animate() {
            cancelAnimationFrame(frame);

            if (reduceMotion) {
                pos = target;
                draw();
                return;
            }

            const tick = () => {
                pos += (target - pos) * 0.14;

                if (Math.abs(target - pos) < 0.002) {
                    pos = target;
                    draw();
                    return;
                }
                draw();
                frame = requestAnimationFrame(tick);
            };
            frame = requestAnimationFrame(tick);
        }

        function updateActive() {
            const index = current();

            items.forEach((item, i) => item.classList.toggle("is-active", i === index));
            ui.caption.textContent = books[index].title;
        }

        function go(delta) {
            if (!count()) return;

            target += delta;
            updateActive();
            animate();
        }

        function stopAutoplay() {
            clearInterval(timer);
            timer = null;
        }

        function startAutoplay() {
            stopAutoplay();
            if (reduceMotion || count() < 2 || !CONFIG.autoplayMs) return;

            timer = setInterval(() => {
                if (!document.hidden) go(1);
            }, CONFIG.autoplayMs);
        }

        function showMessage(text) {
            stopAutoplay();
            cancelAnimationFrame(frame);
            books = [];
            items = [];
            ui.stage.style.height = "200px";
            ui.track.innerHTML = `<div class="ourlib-na__msg">${esc(text)}</div>`;
            ui.caption.textContent = "";
        }

        function render(list) {
            books = list;
            pos = target = 0;

            ui.track.innerHTML = books.map(itemHTML).join("");
            items = Array.from(ui.track.querySelectorAll(".ourlib-na__item"));

            layout();
            updateActive();
            startAutoplay();

            books.forEach((book, i) => loadCover(items[i].firstElementChild, book));
        }

        async function load(branch) {
            const id = ++requestId;

            showMessage("Loading…");

            try {
                const rows = await getReport(CONFIG.reports.newArrivals, branch);
                if (id !== requestId) return;       // a newer tab was selected

                const list = rows
                    .filter((row) => row && row.biblionumber)
                    .slice(0, CONFIG.maxBooks)
                    .map((row) => Object.assign({}, row, { title: row.title || "Untitled" }));

                if (list.length) render(list);
                else showMessage("No new arrivals found.");

            } catch (error) {
                if (id !== requestId) return;
                console.error("New Arrivals:", error);
                showMessage("Could not load new arrivals.");
            }
        }


        /* Single-report mode: one report returns every branch, tabs are built from it */

        function showFromRows(branch) {
            const seen = {};

            const list = allRows
                .filter((row) => !branch || String(row.branchcode || "") === branch)
                .filter((row) => {
                    if (seen[row.biblionumber]) return false;
                    seen[row.biblionumber] = true;
                    return true;
                })
                .slice(0, CONFIG.maxBooks)
                .map((row) => Object.assign({}, row, { title: row.title || "Untitled" }));

            if (list.length) render(list);
            else showMessage("No new arrivals found.");
        }

        async function loadAll() {
            const id = ++requestId;

            showMessage("Loading…");

            try {
                const rows = await getReport(CONFIG.reports.newArrivals, "");
                if (id !== requestId) return;

                allRows = rows.filter((row) => row && row.biblionumber);

                if (!allRows.length) {
                    showMessage("No new arrivals found.");
                    return;
                }

                if (allRows.some((row) => row.branchcode)) buildTabs(allRows);
                else showFromRows("");
            } catch (error) {
                if (id !== requestId) return;
                console.error("New Arrivals:", error);
                showMessage("Could not load new arrivals.");
            }
        }


        /* Navigation: buttons, keyboard, drag / swipe */

        ui.prev.addEventListener("click", () => { go(-1); startAutoplay(); });
        ui.next.addEventListener("click", () => { go(1); startAutoplay(); });

        ui.stage.addEventListener("keydown", (event) => {
            if (event.key === "ArrowLeft") go(-1);
            else if (event.key === "ArrowRight") go(1);
        });

        ui.stage.addEventListener("mouseenter", stopAutoplay);
        ui.stage.addEventListener("mouseleave", startAutoplay);

        let startX = null;
        let dragged = false;

        ui.stage.addEventListener("pointerdown", (event) => {
            if (event.target.closest(".ourlib-na__btn")) return;
            startX = event.clientX;
            dragged = false;
        });

        ui.stage.addEventListener("pointermove", (event) => {
            if (startX !== null && Math.abs(event.clientX - startX) > 10) {
                ui.stage.classList.add("is-dragging");
            }
        });

        window.addEventListener("pointerup", (event) => {
            if (startX === null) return;

            const dx = event.clientX - startX;
            startX = null;
            ui.stage.classList.remove("is-dragging");

            if (Math.abs(dx) > 40) {
                dragged = true;
                go(dx < 0 ? 1 : -1);
            }
        });

        /* Side covers rotate to the front; the front one opens the record */
        ui.track.addEventListener("click", (event) => {
            const item = event.target.closest(".ourlib-na__item");
            if (!item) return;

            if (dragged) {
                event.preventDefault();
                dragged = false;
                return;
            }
            if (item.classList.contains("is-active")) return;

            event.preventDefault();

            const n = count();
            let delta = (((Number(item.dataset.i) - current()) % n) + n) % n;
            if (delta > n / 2) delta -= n;
            go(delta);
        });

        let resizeTimer;
        window.addEventListener("resize", () => {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(layout, 150);
        });


        /* Branch tabs: hidden automatically when there is only one library */

        function selectTab(tab) {
            ui.tabs.querySelectorAll(".ourlib-na__tab").forEach((el) => {
                const on = el === tab;
                el.classList.toggle("is-on", on);
                el.setAttribute("aria-selected", on ? "true" : "false");
            });
            if (allRows) showFromRows(tab.dataset.branch);
            else load(tab.dataset.branch);
        }

        function buildTabs(rows) {
            const codes = Array.from(new Set(
                rows.map((row) => row.branchcode || row.code).filter(Boolean)
            ));

            if (!codes.length) {
                showMessage("No libraries found.");
                return;
            }

            const names = {};
            rows.forEach((row) => {
                const code = row.branchcode || row.code;
                if (code && row.branchname) names[code] = row.branchname;
            });

            ui.tabs.innerHTML = codes.map((code) => `
                <button type="button" role="tab"
                        class="ourlib-na__tab"
                        title="${esc(names[code] || code)}"
                        data-branch="${esc(code)}">${esc(code)}</button>
            `).join("");

            ui.tabs.hidden = codes.length < 2;     // single library -> no tabs

            selectTab(ui.tabs.firstElementChild);
        }

        ui.tabs.addEventListener("click", (event) => {
            const tab = event.target.closest(".ourlib-na__tab");
            if (tab && tab.getAttribute("aria-selected") !== "true") selectTab(tab);
        });

        showMessage("Loading…");

        const branchList = String(CONFIG.branches || "").trim();

        if (CONFIG.reports.branches) {
            getReport(CONFIG.reports.branches, "")
                .then(buildTabs)
                .catch((error) => {
                    console.error("New Arrivals (branches):", error);
                    showMessage("Could not load libraries.");
                });
        } else if (branchList.toLowerCase() === "auto") {
            fetch("/api/v1/public/libraries", {
                credentials: "same-origin",
                headers: { Accept: "application/json" }
            })
                .then((response) => {
                    if (!response.ok) throw new Error("HTTP " + response.status);
                    return response.json();
                })
                .then((list) => buildTabs(
                    (Array.isArray(list) ? list : []).map((lib) => ({ branchcode: lib.library_id }))
                ))
                .catch((error) => {
                    console.error("New Arrivals (libraries API):", error);
                    showMessage("Could not load libraries. Use data-branches=\"CODE1,CODE2\" instead.");
                });
        } else if (branchList) {
            buildTabs(
                branchList.split(",")
                    .map((code) => ({ branchcode: code.trim() }))
                    .filter((row) => row.branchcode)
            );
        } else {
            loadAll();                             // one report: branches come from its rows
        }
    }


    /* ---------- Boot ---------- */

    function start() {
        const root = document.querySelector(CONFIG.container);
        if (!root) return;

        readDataAttributes(root);

        if (!CONFIG.reports.newArrivals) {
            console.error("New Arrivals: set data-arrivals-report on " + CONFIG.container);
            return;
        }

        injectStyles();
        init(root);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", start);
    } else {
        start();
    }
})();
