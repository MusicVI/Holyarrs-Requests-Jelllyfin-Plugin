/* HolyArrs Requests: request movies and shows (by season) straight from Jellyfin.
   Search page: "Request from HolyArrs" results, or Discover rows when the box is empty.
   Movie and show pages: "More like this to request". */
(function () {
    'use strict';
    if (window.__holyArrsRequests) return;
    window.__holyArrsRequests = true;

    var P = 'har';
    var SEARCH_ID = 'holyarrs-requests-section';
    var SIMILAR_ID = 'holyarrs-similar-section';
    var state = { searchKey: null, detailsKey: null, timer: null, seq: 0 };
    var cache = {};

    var css = [
        '.har-sec{margin:1.5em 0 2em;padding:0 3.3%;}',
        '.har-sec h2{font-size:1.35em;font-weight:600;margin:0 0 .2em;}',
        '.har-sub{opacity:.65;font-size:.9em;margin:0 0 .9em;}',
        '.har-row{display:flex;gap:1em;overflow-x:auto;padding:.3em .1em 1em;scroll-snap-type:x proximity;}',
        '.har-card{flex:0 0 auto;width:10.5em;scroll-snap-align:start;}',
        '.har-poster{position:relative;width:100%;aspect-ratio:2/3;border-radius:.6em;overflow:hidden;background:rgba(255,255,255,.06);box-shadow:0 .3em 1em rgba(0,0,0,.35);cursor:pointer;transition:transform .15s;}',
        '.har-poster:hover{transform:translateY(-3px);}',
        '.har-poster img{width:100%;height:100%;object-fit:cover;display:block;}',
        '.har-noimg{display:flex;align-items:center;justify-content:center;height:100%;padding:.5em;text-align:center;opacity:.6;font-size:.85em;}',
        '.har-badge{position:absolute;top:.45em;left:.45em;font-size:.7em;font-weight:600;padding:.2em .55em;border-radius:1em;background:rgba(0,0,0,.65);backdrop-filter:blur(6px);}',
        '.har-badge.har-have{background:rgba(34,160,90,.85);}',
        '.har-title{font-size:.9em;margin:.55em 0 .1em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
        '.har-meta{font-size:.75em;opacity:.6;margin-bottom:.45em;}',
        '.har-btn{width:100%;border:0;border-radius:.5em;padding:.55em .4em;font:inherit;font-size:.8em;font-weight:600;cursor:pointer;color:#fff;background:rgba(255,255,255,.14);transition:background .15s,transform .1s;}',
        '.har-btn:hover{background:rgba(255,255,255,.24);}',
        '.har-btn:active{transform:scale(.97);}',
        '.har-btn.har-go{background:#00a4dc;}',
        '.har-btn.har-go:hover{background:#13b6ee;}',
        '.har-btn[disabled]{cursor:default;opacity:.7;background:rgba(255,255,255,.08);transform:none;}',
        '.har-msg{opacity:.7;font-size:.9em;padding:.5em 0;}',
        '.har-overlay{position:fixed;inset:0;z-index:99990;background:rgba(0,0,0,.6);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:1em;animation:har-fade .15s ease-out;}',
        '@keyframes har-fade{from{opacity:0}to{opacity:1}}',
        '.har-modal{position:relative;display:flex;gap:1.4em;width:min(46em,100%);max-height:min(90vh,44em);overflow:auto;background:#181b22;color:#fff;border-radius:1em;padding:1.5em;box-shadow:0 1em 3em rgba(0,0,0,.6);}',
        '.har-modal .har-mposter{flex:0 0 11em;align-self:flex-start;aspect-ratio:2/3;border-radius:.7em;overflow:hidden;background:rgba(255,255,255,.06);}',
        '.har-modal .har-mposter img{width:100%;height:100%;object-fit:cover;display:block;}',
        '.har-mbody{flex:1;min-width:0;}',
        '.har-mbody h3{font-size:1.45em;font-weight:700;margin:0 2em .15em 0;}',
        '.har-mmeta{opacity:.6;font-size:.85em;margin-bottom:.8em;}',
        '.har-over{font-size:.9em;line-height:1.45;opacity:.85;margin:0 0 1.1em;}',
        '.har-close{position:absolute;top:.7em;right:.8em;width:2em;height:2em;border:0;border-radius:50%;background:rgba(255,255,255,.1);color:#fff;font-size:1.1em;cursor:pointer;}',
        '.har-close:hover{background:rgba(255,255,255,.2);}',
        '.har-seasons{display:flex;flex-direction:column;gap:.35em;margin:.4em 0 .9em;}',
        '.har-season{display:flex;align-items:center;gap:.7em;padding:.55em .75em;border-radius:.55em;background:rgba(255,255,255,.06);cursor:pointer;user-select:none;}',
        '.har-season:hover{background:rgba(255,255,255,.1);}',
        '.har-season.har-locked{cursor:default;opacity:.6;}',
        '.har-season.har-locked:hover{background:rgba(255,255,255,.06);}',
        '.har-season input{width:1.15em;height:1.15em;accent-color:#00a4dc;margin:0;cursor:inherit;}',
        '.har-season .har-sname{flex:1;font-size:.92em;}',
        '.har-season .har-scount{opacity:.55;font-size:.8em;}',
        '.har-tag{font-size:.7em;font-weight:600;padding:.15em .5em;border-radius:1em;background:rgba(255,255,255,.12);}',
        '.har-tag.har-have{background:rgba(34,160,90,.8);}',
        '.har-tag.har-partial{background:rgba(220,150,30,.8);}',
        '.har-tag.har-req{background:rgba(0,164,220,.7);}',
        '.har-tools{display:flex;flex-wrap:wrap;gap:.5em 1.2em;align-items:center;font-size:.85em;margin:.2em 0 .3em;}',
        '.har-tools label{display:flex;align-items:center;gap:.4em;cursor:pointer;opacity:.85;}',
        '.har-tools a{color:#4fc3f7;cursor:pointer;text-decoration:none;}',
        '.har-actions{display:flex;gap:.6em;flex-wrap:wrap;}',
        '.har-actions .har-btn{width:auto;padding:.7em 1.3em;font-size:.9em;}',
        '.har-opts{margin:.2em 0 1em;display:flex;flex-direction:column;gap:.7em;}',
        '.har-flabel{font-size:.78em;font-weight:600;opacity:.65;text-transform:uppercase;letter-spacing:.04em;margin-bottom:.35em;}',
        '.har-chips{display:flex;gap:.45em;flex-wrap:wrap;}',
        '.har-chip{border:1px solid rgba(255,255,255,.18);background:transparent;color:#fff;border-radius:2em;padding:.35em .95em;font:inherit;font-size:.85em;cursor:pointer;}',
        '.har-chip.har-on{background:#00a4dc;border-color:#00a4dc;}',
        '.har-chip[disabled]{opacity:.4;cursor:default;}',
        '.har-adv{border-radius:.55em;background:rgba(255,255,255,.04);padding:.5em .75em;}',
        '.har-adv summary{cursor:pointer;font-size:.88em;opacity:.85;}',
        '.har-adv-body{display:grid;grid-template-columns:1fr 1fr;gap:.7em;margin-top:.7em;}',
        '.har-adv select{width:100%;background:#22262f;color:#fff;border:1px solid rgba(255,255,255,.15);border-radius:.45em;padding:.5em .55em;font:inherit;font-size:.88em;}',
        '.har-note{grid-column:1/-1;font-size:.78em;opacity:.6;}',
        '@media (max-width:600px){.har-adv-body{grid-template-columns:1fr;}',
        '}',
        '@media (max-width:600px){.har-modal{flex-direction:column;padding:1.2em;}.har-modal .har-mposter{flex-basis:auto;width:7.5em;}}'
    ].join('');

    function addStyle() {
        if (document.getElementById('holyarrs-requests-style')) return;
        var s = document.createElement('style');
        s.id = 'holyarrs-requests-style';
        s.textContent = css;
        document.head.appendChild(s);
    }

    function api() { return window.ApiClient; }

    function request(method, path, body) {
        var c = api();
        var opts = { method: method, headers: { 'Authorization': 'MediaBrowser Token="' + c.accessToken() + '"', 'Accept': 'application/json' } };
        if (body) {
            opts.headers['Content-Type'] = 'application/json';
            opts.body = JSON.stringify(body);
        }
        return fetch(c.getUrl(path), opts).then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (j) {
                if (!r.ok) throw new Error((j && j.error) || ('Error ' + r.status));
                return j;
            });
        });
    }

    function cached(key, ttlMs, fn) {
        var hit = cache[key];
        if (hit && Date.now() - hit.at < ttlMs) return hit.p;
        var p = fn().catch(function (e) { delete cache[key]; throw e; });
        cache[key] = { at: Date.now(), p: p };
        return p;
    }

    function el(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }

    function toast(text) {
        try {
            if (window.require) { window.require(['toast'], function (t) { t(text); }); return; }
        } catch (e) { /* fall through */ }
        var t = el('div', null, text);
        t.style.cssText = 'position:fixed;left:50%;bottom:2em;transform:translateX(-50%);background:rgba(20,20,20,.92);color:#fff;padding:.8em 1.2em;border-radius:.6em;z-index:99999;font-size:.95em;box-shadow:0 .4em 1.2em rgba(0,0,0,.4);';
        document.body.appendChild(t);
        setTimeout(function () { t.remove(); }, 3500);
    }

    function openInJellyfin(id) {
        closeModal();
        // Go through Jellyfin's own router, as Jellyfin's cards do; a bare hash change can leave a blank page.
        var page = window.Emby && window.Emby.Page;
        var serverId = api().serverId();
        try {
            if (page && typeof page.showItem === 'function') { page.showItem(id, serverId); return; }
            if (page && typeof page.show === 'function') { page.show('/details?id=' + id + '&serverId=' + serverId); return; }
        } catch (e) { /* fall back to the hash below */ }
        window.location.hash = '#/details?id=' + id + '&serverId=' + serverId;
    }

    function forgetCaches() { cache = {}; }

    /* ---------- cards ---------- */

    var BADGES = { available: 'In library', requested: 'Requested', blocked: 'Not allowed' };

    function setBadge(poster, text, have) {
        var b = poster.querySelector('.har-badge');
        if (!b) { b = el('span', 'har-badge'); poster.appendChild(b); }
        b.textContent = text;
        b.classList.toggle('har-have', !!have);
    }

    function card(item) {
        var c = el('div', 'har-card');
        var p = el('div', 'har-poster');
        if (item.poster) {
            var img = el('img');
            img.loading = 'lazy';
            img.alt = '';
            img.src = item.poster;
            p.appendChild(img);
        } else {
            p.appendChild(el('div', 'har-noimg', item.name || ''));
        }
        if (BADGES[item.status]) setBadge(p, BADGES[item.status], item.status === 'available');
        p.title = item.name || '';
        p.addEventListener('click', function () { openModal(item, function () { refreshCard(); }); });
        c.appendChild(p);
        c.appendChild(el('div', 'har-title', item.name || 'Unknown'));
        c.appendChild(el('div', 'har-meta', (item.kind === 'show' ? 'Show' : 'Movie') + (item.year ? ' · ' + item.year : '')));

        var btn = el('button', 'har-btn');
        btn.type = 'button';
        c.appendChild(btn);

        function refreshCard() {
            btn.className = 'har-btn';
            btn.disabled = false;
            btn.onclick = null;
            if (BADGES[item.status]) setBadge(p, BADGES[item.status], item.status === 'available');
            if (item.status === 'available') {
                btn.textContent = 'Open';
                if (item.jellyfinId) btn.onclick = function () { openInJellyfin(item.jellyfinId); };
                else btn.disabled = true;
            } else if (item.status === 'blocked') {
                btn.textContent = 'Not allowed';
                btn.disabled = true;
            } else if (item.kind === 'show') {
                btn.textContent = item.status === 'requested' ? 'Seasons…' : 'Request…';
                if (item.status !== 'requested') btn.classList.add('har-go');
                btn.onclick = function () { openModal(item, refreshCard); };
            } else if (item.status === 'requested') {
                btn.textContent = 'Requested';
                btn.disabled = true;
            } else {
                btn.textContent = 'Request';
                btn.classList.add('har-go');
                btn.onclick = function () { requestMovie(item, btn, refreshCard); };
            }
        }
        refreshCard();
        return c;
    }

    function requestMovie(item, btn, done, extra) {
        btn.disabled = true;
        btn.classList.remove('har-go');
        var label = btn.textContent;
        btn.textContent = 'Sending…';
        request('POST', 'HolyArrsRequests/Ask', merge({ kind: 'movie', tmdbId: item.tmdbId, name: item.name, poster: item.poster }, extra || {}))
            .then(function () {
                item.status = 'requested';
                forgetCaches();
                toast((extra && extra.libraryFolderId !== undefined ? 'Added ' : 'Requested ') + item.name + '. HolyArrs is on it.');
                if (done) done();
            })
            .catch(function (e) {
                btn.disabled = false;
                btn.classList.add('har-go');
                btn.textContent = label;
                toast('Could not request: ' + e.message);
            });
    }

    function rowSection(id, title, sub) {
        var sec = el('div', 'har-sec');
        if (id) sec.id = id;
        sec.appendChild(el('h2', null, title));
        if (sub) sec.appendChild(el('p', 'har-sub', sub));
        return sec;
    }

    function fillRow(sec, items, emptyText) {
        var old = sec.querySelector('.har-row, .har-msg');
        while (old) { old.remove(); old = sec.querySelector('.har-row, .har-msg'); }
        if (!items || !items.length) {
            if (emptyText) sec.appendChild(el('div', 'har-msg', emptyText));
            return false;
        }
        var row = el('div', 'har-row');
        items.forEach(function (it) { row.appendChild(card(it)); });
        sec.appendChild(row);
        return true;
    }

    /* ---------- modal with season picker ---------- */

    var modalEl = null;
    function closeModal() {
        if (modalEl) { modalEl.remove(); modalEl = null; }
        document.removeEventListener('keydown', onKey, true);
    }
    function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); closeModal(); } }

    function openModal(item, onChange) {
        closeModal();
        addStyle();
        var ov = el('div', 'har-overlay');
        var m = el('div', 'har-modal');
        ov.appendChild(m);
        ov.addEventListener('click', function (e) { if (e.target === ov) closeModal(); });
        var x = el('button', 'har-close', '✕');
        x.type = 'button';
        x.setAttribute('aria-label', 'Close');
        x.addEventListener('click', closeModal);
        m.appendChild(x);

        var mp = el('div', 'har-mposter');
        if (item.poster) { var img = el('img'); img.src = item.poster; img.alt = ''; mp.appendChild(img); }
        m.appendChild(mp);
        var body = el('div', 'har-mbody');
        m.appendChild(body);
        body.appendChild(el('h3', null, item.name || 'Unknown'));
        var meta = el('div', 'har-mmeta', (item.kind === 'show' ? 'Show' : 'Movie') + (item.year ? ' · ' + item.year : ''));
        body.appendChild(meta);
        if (item.overview) body.appendChild(el('p', 'har-over', item.overview));
        var area = el('div');
        body.appendChild(area);

        document.body.appendChild(ov);
        modalEl = ov;
        document.addEventListener('keydown', onKey, true);

        if (item.kind === 'show') showSeasons(item, area, meta, onChange);
        else movieActions(item, area, onChange);
    }

    function movieActions(item, area, onChange) {
        area.innerHTML = '';
        var actions = el('div', 'har-actions');
        area.appendChild(actions);
        if (item.jellyfinId) {
            var open = el('button', 'har-btn har-go', 'Play in Jellyfin');
            open.type = 'button';
            open.onclick = function () { openInJellyfin(item.jellyfinId); };
            actions.appendChild(open);
            return;
        }
        var b = el('button', 'har-btn');
        b.type = 'button';
        actions.appendChild(b);
        if (item.status === 'blocked') { b.textContent = 'Not allowed'; b.disabled = true; return; }
        if (item.status === 'requested') { b.textContent = 'Already requested'; b.disabled = true; return; }
        b.textContent = 'Request movie';
        var opts = optionsBlock('movie', false);
        area.insertBefore(opts.node, actions);
        b.classList.add('har-go');
        b.onclick = function () {
            requestMovie(item, b, function () {
                b.textContent = 'Requested ✓';
                if (opts.node.parentNode) opts.node.remove();
                if (onChange) onChange();
            }, opts.get());
        };
    }

    /* Quality chips for everyone; folder and quality profile for admins, like Seerr's advanced options. */
    function optionsBlock(kind, inHolyArrs) {
        var wrap = el('div', 'har-opts');
        var choice = { quality: null, libraryFolderId: 0, pickRulesId: 0 };
        var api_ = {
            node: wrap,
            get: function () {
                var o = {};
                if (choice.libraryFolderId || choice.pickRulesId) {
                    o.libraryFolderId = choice.libraryFolderId;
                    o.pickRulesId = choice.pickRulesId;
                } else if (choice.quality) {
                    o.quality = choice.quality;
                }
                return o;
            }
        };
        cached('opt:' + kind, 300000, function () {
            return request('GET', 'HolyArrsRequests/Options?kind=' + kind);
        }).then(function (o) {
            var chips = [];
            if (o.qualities && o.qualities.length > 1) {
                var qf = el('div');
                qf.appendChild(el('div', 'har-flabel', 'Quality'));
                var row = el('div', 'har-chips');
                o.qualities.forEach(function (q, i) {
                    var c = el('button', 'har-chip' + (i === 0 ? ' har-on' : ''), q.label);
                    c.type = 'button';
                    c.onclick = function () {
                        chips.forEach(function (x) { x.classList.remove('har-on'); });
                        c.classList.add('har-on');
                        choice.quality = q.id;
                    };
                    chips.push(c);
                    row.appendChild(c);
                });
                choice.quality = o.qualities[0].id;
                qf.appendChild(row);
                wrap.appendChild(qf);
            }
            if (!o.isAdmin || inHolyArrs || !o.folders || !o.folders.length) return;

            var adv = el('details', 'har-adv');
            adv.appendChild(el('summary', null, 'Advanced: folder and quality profile'));
            var grid = el('div', 'har-adv-body');
            adv.appendChild(grid);

            function select(label, options) {
                var f = el('div');
                f.appendChild(el('div', 'har-flabel', label));
                var s = el('select');
                options.forEach(function (op) {
                    var e = el('option', null, op[1]);
                    e.value = String(op[0]);
                    s.appendChild(e);
                });
                f.appendChild(s);
                grid.appendChild(f);
                return s;
            }
            var fs = select('Folder', [[0, 'Automatic']].concat(o.folders.map(function (f) { return [f.id, f.label + ' (' + f.path + ')']; })));
            var rs = select('Quality profile', [[0, 'Automatic']].concat(o.rules.map(function (r) { return [r.id, r.name]; })));
            var note = el('div', 'har-note', 'Automatic lets HolyArrs choose, as for any request. Picking a folder or profile adds the title straight to HolyArrs with your choice.');
            grid.appendChild(note);

            function sync() {
                choice.libraryFolderId = parseInt(fs.value, 10) || 0;
                choice.pickRulesId = parseInt(rs.value, 10) || 0;
                var custom = choice.libraryFolderId || choice.pickRulesId;
                chips.forEach(function (c) { c.disabled = !!custom; });
            }
            fs.onchange = function () {
                var f = o.folders.filter(function (x) { return String(x.id) === fs.value; })[0];
                if (f && f.defaultRulesId) rs.value = String(f.defaultRulesId);
                if (!f) rs.value = '0';
                sync();
            };
            rs.onchange = sync;
            wrap.appendChild(adv);
        }).catch(function () { /* options are optional; plain requests still work */ });
        return api_;
    }

    function merge(a, b) { for (var k in b) a[k] = b[k]; return a; }

    function seasonName(n) { return n === 0 ? 'Specials' : 'Season ' + n; }

    function showSeasons(item, area, meta, onChange) {
        area.innerHTML = '';
        area.appendChild(el('div', 'har-msg', 'Loading seasons…'));
        request('GET', 'HolyArrsRequests/Show?tmdbId=' + encodeURIComponent(item.tmdbId)).then(function (d) {
            if (!modalEl) return;
            area.innerHTML = '';
            if (d.status) meta.textContent += ' · ' + d.status.charAt(0).toUpperCase() + d.status.slice(1);
            if (d.jellyfinId) item.jellyfinId = d.jellyfinId;

            var seasons = d.seasons || [];
            if (d.neverAdd) {
                area.appendChild(el('div', 'har-msg', 'HolyArrs is set to never add this show.'));
                return;
            }

            var picked = {};
            var boxes = [];
            var tools = el('div', 'har-tools');
            var selectAll = el('a', null, 'Select all missing');
            var futureLbl = el('label');
            var future = el('input');
            future.type = 'checkbox';
            futureLbl.appendChild(future);
            futureLbl.appendChild(document.createTextNode('Only new episodes from now on'));
            tools.appendChild(selectAll);
            tools.appendChild(futureLbl);

            var list = el('div', 'har-seasons');
            var openable = 0;
            seasons.forEach(function (s) {
                var locked = s.state === 'have' || s.state === 'requested';
                var row = el('label', 'har-season' + (locked ? ' har-locked' : ''));
                var cb = el('input');
                cb.type = 'checkbox';
                cb.disabled = locked;
                cb.checked = locked;
                row.appendChild(cb);
                row.appendChild(el('span', 'har-sname', seasonName(s.number)));
                if (s.episodes) row.appendChild(el('span', 'har-scount', s.episodes + ' ep'));
                var tag = { have: ['In library', 'har-have'], partial: ['Partly here', 'har-partial'], requested: ['Requested', 'har-req'] }[s.state];
                if (tag) row.appendChild(el('span', 'har-tag ' + tag[1], tag[0]));
                if (!locked) {
                    openable++;
                    boxes.push({ n: s.number, cb: cb });
                    cb.addEventListener('change', function () {
                        if (cb.checked) picked[s.number] = true; else delete picked[s.number];
                        update();
                    });
                }
                list.appendChild(row);
            });

            var actions = el('div', 'har-actions');
            var go = el('button', 'har-btn har-go');
            go.type = 'button';
            actions.appendChild(go);
            if (d.jellyfinId) {
                var open = el('button', 'har-btn', 'Open in Jellyfin');
                open.type = 'button';
                open.onclick = function () { openInJellyfin(d.jellyfinId); };
                actions.appendChild(open);
            }

            if (!seasons.length) {
                area.appendChild(el('div', 'har-msg', 'No season list yet. You can still request the whole show.'));
            } else if (!openable) {
                area.appendChild(el('div', 'har-msg', 'Every season is already here or requested.'));
            } else {
                area.appendChild(tools);
            }
            if (seasons.length) area.appendChild(list);
            var opts = (openable || !seasons.length) ? optionsBlock('show', !!d.inHolyArrs) : null;
            if (opts) area.appendChild(opts.node);
            area.appendChild(actions);

            selectAll.onclick = function () {
                var all = boxes.every(function (b) { return b.n === 0 || b.cb.checked; });
                boxes.forEach(function (b) {
                    if (b.n === 0) return; // specials stay opt-in
                    b.cb.checked = !all;
                    if (b.cb.checked) picked[b.n] = true; else delete picked[b.n];
                });
                update();
            };
            future.addEventListener('change', update);

            function chosen() { return Object.keys(picked).map(Number).sort(function (a, b) { return a - b; }); }
            function update() {
                var n = chosen().length;
                boxes.forEach(function (b) { b.cb.disabled = future.checked; });
                list.style.opacity = future.checked ? '.45' : '';
                selectAll.textContent = boxes.length && boxes.every(function (b) { return b.n === 0 || b.cb.checked; }) ? 'Clear' : 'Select all missing';
                if (future.checked) {
                    go.textContent = 'Request new episodes';
                    go.disabled = false;
                } else if (!seasons.length) {
                    go.textContent = 'Request whole show';
                    go.disabled = false;
                } else {
                    go.textContent = n ? 'Request ' + n + ' season' + (n === 1 ? '' : 's') : 'Pick seasons';
                    go.disabled = !n;
                }
                if (go.disabled) go.classList.remove('har-go'); else go.classList.add('har-go');
                if (!openable && seasons.length) go.style.display = 'none';
            }
            update();

            go.onclick = function () {
                var body = { kind: 'show', tmdbId: item.tmdbId, name: item.name, poster: item.poster };
                if (future.checked) body.futureOnly = true;
                else if (seasons.length) body.seasons = chosen();
                var extra = opts ? opts.get() : {};
                merge(body, extra);
                go.disabled = true;
                go.classList.remove('har-go');
                go.textContent = 'Sending…';
                request('POST', 'HolyArrsRequests/Ask', body).then(function () {
                    forgetCaches();
                    var what = future.checked ? 'new episodes of ' + item.name
                        : body.seasons ? item.name + ' (' + body.seasons.map(seasonName).join(', ') + ')' : item.name;
                    toast((extra.libraryFolderId !== undefined ? 'Added ' : 'Requested ') + what + '. HolyArrs is on it.');
                    if (item.status === 'none') item.status = 'requested';
                    if (onChange) onChange();
                    showSeasons(item, area, meta, onChange);
                    meta.textContent = (item.kind === 'show' ? 'Show' : 'Movie') + (item.year ? ' · ' + item.year : '');
                }).catch(function (e) {
                    toast('Could not request: ' + e.message);
                    update();
                });
            };
        }).catch(function (e) {
            area.innerHTML = '';
            area.appendChild(el('div', 'har-msg', 'Could not load seasons: ' + e.message));
        });
    }

    /* ---------- search page ---------- */

    function visible(nodes) {
        for (var i = 0; i < nodes.length; i++) {
            if (!nodes[i].classList.contains('hide') && nodes[i].offsetParent !== null) return nodes[i];
        }
        return null;
    }

    function searchPage() { return visible(document.querySelectorAll('#searchPage')); }

    function currentQuery(page) {
        var input = page && page.querySelector('.searchfields-txtSearch, input[type="search"]');
        if (input) return input.value || '';
        var m = /[?&]query=([^&]*)/.exec(window.location.hash || '');
        return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : '';
    }

    function mountPoint(page, id) {
        var sec = page.querySelector('#' + id);
        if (!sec) {
            sec = el('div');
            sec.id = id;
            page.appendChild(sec);
        }
        return sec;
    }

    function runSearch(page, query) {
        var root = mountPoint(page, SEARCH_ID);
        var my = ++state.seq;
        root.innerHTML = '';
        root.dataset.key = query;
        if (query.length >= 2) {
            var sec = rowSection(null, 'Request from HolyArrs', 'Not finding it above? Pick a title to request it, or choose seasons for a show.');
            sec.appendChild(el('div', 'har-msg', 'Searching…'));
            root.appendChild(sec);
            cached('s:' + query.toLowerCase(), 120000, function () {
                return request('GET', 'HolyArrsRequests/Search?query=' + encodeURIComponent(query));
            }).then(function (d) {
                if (my === state.seq) fillRow(sec, d.results, 'Nothing found for "' + query + '".');
            }).catch(function (e) {
                if (my === state.seq) fillRow(sec, null, e.message);
            });
            return;
        }
        var rows = [
            ['Trending now', 'row=trending'],
            ['Popular movies', 'row=popular&kind=movie'],
            ['Popular shows', 'row=popular&kind=show'],
            ['Coming soon', 'row=upcoming&kind=movie']
        ];
        rows.forEach(function (r, i) {
            var sec = rowSection(null, r[0], i === 0 ? 'Discover from HolyArrs. Tap a poster for details and seasons.' : null);
            sec.appendChild(el('div', 'har-msg', 'Loading…'));
            root.appendChild(sec);
            cached('d:' + r[1], 600000, function () {
                return request('GET', 'HolyArrsRequests/Discover?' + r[1]);
            }).then(function (d) {
                if (my !== state.seq) return;
                if (!fillRow(sec, d.results, null)) sec.remove();
            }).catch(function (e) {
                if (my === state.seq) fillRow(sec, null, e.message);
            });
        });
    }

    function tickSearch() {
        var page = searchPage();
        if (!page) return;
        var q = currentQuery(page).trim();
        var present = page.querySelector('#' + SEARCH_ID + ' .har-sec');
        if (q === state.searchKey && present) return;
        if (q === state.searchKey && state.timer) return;
        state.searchKey = q;
        clearTimeout(state.timer);
        state.timer = setTimeout(function () {
            state.timer = null;
            var pg = searchPage();
            if (pg) runSearch(pg, currentQuery(pg).trim());
        }, present ? 450 : 50);
    }

    /* ---------- movie and show pages ---------- */

    function detailsId() {
        var m = /[?&]id=([0-9a-fA-F-]{32,36})/.exec(window.location.hash || '');
        return m ? m[1].replace(/-/g, '').toLowerCase() : null;
    }

    function tickDetails() {
        var id = detailsId();
        if (!id) return;
        var page = visible(document.querySelectorAll('.itemDetailPage'));
        if (!page) return;
        var host = page.querySelector('.detailPageContent') || page;
        var existing = host.querySelector('#' + SIMILAR_ID);
        if (existing && existing.dataset.key === id) return;
        if (state.detailsKey === id && !existing) return; // nothing to show for this one
        if (existing) existing.remove();
        state.detailsKey = id;
        cached('sim:' + id, 600000, function () {
            return request('GET', 'HolyArrsRequests/Similar?itemId=' + id);
        }).then(function (d) {
            if (detailsId() !== id || !d.results || !d.results.length) return;
            var pg = visible(document.querySelectorAll('.itemDetailPage'));
            if (!pg) return;
            var h = pg.querySelector('.detailPageContent') || pg;
            if (h.querySelector('#' + SIMILAR_ID)) return;
            var sec = rowSection(SIMILAR_ID, 'More like this to request', 'Not in your library yet. Tap a poster for details, or request it from here.');
            sec.dataset.key = id;
            fillRow(sec, d.results, null);
            h.appendChild(sec);
        }).catch(function () { /* quiet on details pages */ });
    }

    function tick() {
        var c = api();
        if (!c || !c.accessToken || !c.accessToken()) return;
        var hash = window.location.hash || '';
        if (/#\/search/i.test(hash)) { addStyle(); tickSearch(); } else { state.searchKey = null; }
        if (/#\/details/i.test(hash)) { addStyle(); tickDetails(); } else { state.detailsKey = null; }
    }

    setInterval(tick, 400);
    window.addEventListener('hashchange', function () { closeModal(); tick(); });
})();
