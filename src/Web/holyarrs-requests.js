/* HolyArrs Requests: request movies and shows (by season) straight from Jellyfin.
   Search page: "Request from HolyArrs" results, or Discover rows when the box is empty.
   Movie and show pages: "More like this to request", download progress, and (admins) a link to HolyArrs.
   Home tabs: Requests (downloads and requests) and Calendar (upcoming episodes and release dates). */
(function () {
    'use strict';
    if (window.__holyArrsRequests) return;
    window.__holyArrsRequests = true;

    var P = 'har';
    var SEARCH_ID = 'holyarrs-requests-section';
    var SIMILAR_ID = 'holyarrs-similar-section';
    var state = { searchKey: null, detailsKey: null, timer: null, seq: 0 };
    var cache = {};

    /* Written for old TV browsers too (webOS/Tizen ship old Chromium): no aspect-ratio, flex gap, inset or min(). */
    var BLUE = '#00a4dc';
    var RING = '0 0 0 .18em ' + BLUE;
    var css = [
        '.har-sec{margin:1.5em 0 2em;padding:0 3.3%;}',
        '.har-sec h2{font-size:1.35em;font-weight:600;margin:0 0 .2em;}',
        '.har-sub{opacity:.65;font-size:.9em;margin:0 0 .9em;}',
        '.har-row{position:relative;display:flex;overflow-x:auto;overflow-y:hidden;padding:.6em .4em 1em;margin:0 -.4em;-webkit-overflow-scrolling:touch;scroll-snap-type:x proximity;scroll-padding:0 .4em;}',
        '.har-card{flex:0 0 auto;width:10.5em;margin-right:1em;scroll-snap-align:start;}',
        '.har-card:last-child{margin-right:.4em;}',
        /* Poster is a real button so remotes, keyboards and screen readers can reach it. */
        '.har-poster{display:block;position:relative;width:100%;height:0;padding:150% 0 0;margin:0;border:0;font:inherit;color:inherit;text-align:left;border-radius:.6em;overflow:hidden;background:rgba(255,255,255,.06);box-shadow:0 .3em 1em rgba(0,0,0,.35);cursor:pointer;transition:transform .15s,box-shadow .15s;-webkit-tap-highlight-color:transparent;}',
        '.har-poster img,.har-noimg{position:absolute;top:0;left:0;width:100%;height:100%;}',
        '.har-poster img{object-fit:cover;display:block;}',
        '.har-noimg{display:flex;align-items:center;justify-content:center;padding:.5em;box-sizing:border-box;text-align:center;opacity:.6;font-size:.85em;}',
        '.har-badge{position:absolute;top:.45em;left:.45em;font-size:.7em;font-weight:600;padding:.2em .55em;border-radius:1em;background:rgba(0,0,0,.7);}',
        '.har-badge.har-have{background:rgba(34,160,90,.9);}',
        '.har-title{font-size:.9em;margin:.55em 0 .1em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
        '.har-meta{font-size:.75em;opacity:.6;margin-bottom:.45em;}',
        '.har-btn{display:block;width:100%;min-height:2.4em;border:0;border-radius:.5em;padding:.55em .4em;font:inherit;font-size:.8em;font-weight:600;cursor:pointer;color:#fff;background:rgba(255,255,255,.14);transition:background .15s,transform .1s,box-shadow .15s;-webkit-tap-highlight-color:transparent;}',
        '.har-btn:active{transform:scale(.97);}',
        '.har-btn.har-go{background:' + BLUE + ';}',
        '.har-btn[disabled]{cursor:default;opacity:.7;background:rgba(255,255,255,.08);transform:none;}',
        '.har-msg{opacity:.7;font-size:.9em;padding:.5em 0;}',
        /* Hover only where there is a real pointer, so phones don't keep a stuck hover state. */
        '@media (hover:hover){',
        '.har-poster:hover{transform:translateY(-3px);}',
        '.har-btn:hover{background:rgba(255,255,255,.24);}',
        '.har-btn.har-go:hover{background:#13b6ee;}',
        '.har-btn[disabled]:hover{background:rgba(255,255,255,.08);}',
        '.har-season:hover{background:rgba(255,255,255,.1);}',
        '.har-season.har-locked:hover{background:rgba(255,255,255,.06);}',
        '.har-close:hover{background:rgba(255,255,255,.2);}',
        '}',
        /* Focus: a clear ring for keyboards everywhere, and on TVs (old TV browsers lack :focus-visible). */
        '.har-poster:focus,.har-btn:focus,.har-chip:focus,.har-close:focus,.har-link:focus,.har-adv summary:focus,.har-adv select:focus,.har-season input:focus{outline:none;}',
        '.har-poster:focus-visible,.layout-tv .har-poster:focus{box-shadow:' + RING + ',0 .5em 1.4em rgba(0,0,0,.5);transform:scale(1.06);}',
        '.har-btn:focus-visible,.har-chip:focus-visible,.har-close:focus-visible,.har-link:focus-visible,.har-adv summary:focus-visible,.har-adv select:focus-visible,',
        '.layout-tv .har-btn:focus,.layout-tv .har-chip:focus,.layout-tv .har-close:focus,.layout-tv .har-link:focus,.layout-tv .har-adv summary:focus,.layout-tv .har-adv select:focus{box-shadow:0 0 0 .15em #fff;}',
        '.layout-tv .har-btn:focus{transform:scale(1.04);}',
        '.har-season.har-focus{box-shadow:inset 0 0 0 .15em ' + BLUE + ';background:rgba(255,255,255,.12);}',
        /* Window */
        '.har-overlay{position:fixed;top:0;left:0;right:0;bottom:0;z-index:99990;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:1em;box-sizing:border-box;animation:har-fade .15s ease-out;}',
        '@supports ((-webkit-backdrop-filter:blur(4px)) or (backdrop-filter:blur(4px))){.har-overlay{background:rgba(0,0,0,.6);-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);}}',
        '@keyframes har-fade{from{opacity:0}to{opacity:1}}',
        '.har-modal{position:relative;display:flex;align-items:flex-start;width:46em;max-width:100%;max-height:90vh;overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;box-sizing:border-box;background:#181b22;color:#fff;border-radius:1em;padding:1.5em;box-shadow:0 1em 3em rgba(0,0,0,.6);}',
        '.har-mposter{flex:0 0 11em;width:11em;margin-right:1.4em;position:relative;height:0;padding-top:16.5em;border-radius:.7em;overflow:hidden;background:rgba(255,255,255,.06);}',
        '.har-mposter img{position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;display:block;}',
        '.har-mbody{flex:1;min-width:0;}',
        '.har-mbody h3{font-size:1.45em;font-weight:700;margin:0 2em .15em 0;line-height:1.2;}',
        '.har-mmeta{opacity:.6;font-size:.85em;margin-bottom:.8em;}',
        '.har-over{font-size:.9em;line-height:1.45;opacity:.85;margin:0 0 1.1em;}',
        '.har-close{position:absolute;top:.7em;right:.8em;width:2.2em;height:2.2em;border:0;border-radius:50%;background:rgba(255,255,255,.1);color:#fff;font-size:1.1em;line-height:1;cursor:pointer;z-index:2;}',
        '.har-seasons{display:flex;flex-direction:column;margin:.4em 0 .9em;}',
        '.har-season{display:flex;align-items:center;min-height:2.6em;box-sizing:border-box;padding:.55em .75em;margin-bottom:.35em;border-radius:.55em;background:rgba(255,255,255,.06);cursor:pointer;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent;}',
        '.har-season > *{margin-right:.7em;}',
        '.har-season > :last-child{margin-right:0;}',
        '.har-season.har-locked{cursor:default;opacity:.6;}',
        '.har-season input{width:1.25em;height:1.25em;flex:0 0 auto;accent-color:' + BLUE + ';margin:0 .7em 0 0;cursor:inherit;}',
        '.har-season .har-sname{flex:1;font-size:.92em;}',
        '.har-season .har-scount{opacity:.55;font-size:.8em;}',
        '.har-tag{font-size:.7em;font-weight:600;padding:.15em .5em;border-radius:1em;background:rgba(255,255,255,.12);white-space:nowrap;}',
        '.har-tag.har-have{background:rgba(34,160,90,.8);}',
        '.har-tag.har-partial{background:rgba(220,150,30,.8);}',
        '.har-tag.har-req{background:rgba(0,164,220,.7);}',
        '.har-tools{display:flex;flex-wrap:wrap;align-items:center;font-size:.85em;margin:.2em 0 .3em;}',
        '.har-tools > *{margin:0 1.2em .4em 0;}',
        '.har-tools label{display:flex;align-items:center;cursor:pointer;opacity:.85;min-height:2.2em;}',
        '.har-tools label input{margin:0 .45em 0 0;width:1.15em;height:1.15em;accent-color:' + BLUE + ';}',
        '.har-link{border:0;background:none;color:#4fc3f7;font:inherit;padding:.3em .2em;border-radius:.3em;cursor:pointer;min-height:2.2em;}',
        '.har-actions{display:flex;flex-wrap:wrap;}',
        '.har-actions .har-btn{width:auto;padding:.7em 1.3em;font-size:.9em;margin:0 .6em .6em 0;}',
        '.har-opts{margin:.2em 0 1em;}',
        '.har-rules{font-size:.9em;opacity:.8;margin:0 0 .8em;padding:.5em .7em;border-radius:.4em;background:rgba(128,128,128,.15);}',
        '.har-opts > *{margin-bottom:.7em;}',
        '.har-flabel{font-size:.78em;font-weight:600;opacity:.65;text-transform:uppercase;letter-spacing:.04em;margin-bottom:.35em;}',
        '.har-chips{display:flex;flex-wrap:wrap;}',
        '.har-chip{border:1px solid rgba(255,255,255,.18);background:transparent;color:#fff;border-radius:2em;padding:.4em 1em;min-height:2.2em;margin:0 .45em .45em 0;font:inherit;font-size:.85em;cursor:pointer;}',
        '.har-chip.har-on{background:' + BLUE + ';border-color:' + BLUE + ';}',
        '.har-chip[disabled]{opacity:.4;cursor:default;}',
        '.har-adv{border-radius:.55em;background:rgba(255,255,255,.04);padding:.5em .75em;}',
        '.har-adv summary{cursor:pointer;font-size:.88em;opacity:.85;padding:.3em 0;border-radius:.3em;}',
        '.har-adv-body{display:flex;flex-wrap:wrap;margin:.7em -.35em 0;}',
        '.har-adv-body > div{flex:1 1 14em;margin:0 .35em .7em;min-width:0;}',
        '.har-adv-body > .har-note{flex-basis:100%;}',
        '.har-adv select{width:100%;min-height:2.4em;background:#22262f;color:#fff;border:1px solid rgba(255,255,255,.15);border-radius:.45em;padding:.5em .55em;font:inherit;font-size:.88em;}',
        '.har-note{font-size:.78em;opacity:.6;}',
        /* Phones: bottom sheet, small poster beside the title, buttons always in reach. */
        '@media (max-width:600px){',
        '.har-sec{padding:0 4%;}',
        '.har-card{width:8.6em;margin-right:.75em;}',
        '.har-overlay{align-items:flex-end;padding:0;}',
        '.har-modal{display:block;width:100%;max-height:92vh;border-radius:1.1em 1.1em 0 0;padding:1.1em 1.1em 0;animation:har-up .2s ease-out;}',
        '.har-mposter{float:left;width:5.2em;padding-top:7.8em;margin:0 1em .6em 0;}',
        '.har-mbody h3{font-size:1.25em;}',
        '.har-over{clear:both;font-size:.88em;}',
        '.har-actions{position:-webkit-sticky;position:sticky;bottom:0;margin:0 -1.1em;padding:.8em 1.1em;padding-bottom:calc(.8em + env(safe-area-inset-bottom,0px));background:#181b22;box-shadow:0 -.6em 1em rgba(24,27,34,.9);}',
        '.har-actions .har-btn{flex:1 1 auto;margin-bottom:0;}',
        '}',
        '@keyframes har-up{from{transform:translateY(30%);opacity:.4}to{transform:none;opacity:1}}',
        /* TVs: read from the sofa. Bigger cards and text, no scrollbars, posters open the window (fewer stops for the remote). */
        '.layout-tv .har-sec h2{font-size:1.6em;}',
        '.layout-tv .har-card{width:12em;margin-right:1.3em;}',
        '.layout-tv .har-card .har-btn{display:none;}',
        '.layout-tv .har-row{scrollbar-width:none;padding:1em .8em 1.4em;margin:0 -.8em;}',
        '.layout-tv .har-row::-webkit-scrollbar{display:none;}',
        '.layout-tv .har-modal{width:58em;font-size:1.15em;max-height:88vh;}',
        '.layout-tv .har-mposter{flex-basis:14em;width:14em;padding-top:21em;}',
        /* Requests tab */
        '.har-act{padding:1em 0 3em;}',
        '.har-act-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;margin-bottom:.6em;}',
        '.har-act-head h2{font-size:1.6em;font-weight:600;margin:0 1em .3em 0;}',
        '.har-act-tools{display:flex;flex-wrap:wrap;align-items:center;}',
        '.har-seg{display:flex;margin-right:.6em;}',
        '.har-seg .har-chip{margin-right:.3em;}',
        '.har-act-sec{margin:1.2em 0 1.6em;}',
        '.har-act-sec h3{font-size:1.15em;font-weight:600;margin:0 0 .7em;opacity:.9;}',
        '.har-dl-grid,.har-rq-grid{display:flex;flex-wrap:wrap;margin:0 -.4em;}',
        '.har-dl,.har-rq{flex:1 1 22em;max-width:34em;margin:0 .4em .8em;box-sizing:border-box;border-radius:.8em;background:rgba(255,255,255,.06);}',
        '.har-dl{display:flex;padding:.7em;}',
        '.har-dl-link{border:0;color:inherit;font:inherit;text-align:left;cursor:pointer;-webkit-tap-highlight-color:transparent;}',
        '.har-dl-link:focus{outline:none;}',
        '.har-dl-link:focus-visible,.layout-tv .har-dl-link:focus{box-shadow:inset 0 0 0 .18em ' + BLUE + ';}',
        '.har-thumb{flex:0 0 4.2em;width:4.2em;height:6.3em;border-radius:.45em;overflow:hidden;background:rgba(255,255,255,.08);margin-right:.9em;display:flex;align-items:center;justify-content:center;font-size:1.4em;font-weight:700;opacity:.9;}',
        '.har-thumb span{font-size:1em;opacity:.5;}',
        '.har-thumb img{width:100%;height:100%;object-fit:cover;display:block;}',
        '.har-dl-body,.har-rq-body{flex:1;min-width:0;}',
        '.har-dl-title,.har-rq-title{font-weight:600;font-size:.95em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
        '.har-dl-sub,.har-rq-meta{font-size:.8em;opacity:.65;margin:.15em 0 .45em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
        '.har-dl-line{font-size:.8em;opacity:.8;margin-top:.45em;}',
        '.har-dl-note{font-size:.75em;opacity:.6;margin-top:.3em;}',
        '.har-bar{height:.45em;border-radius:1em;background:rgba(255,255,255,.12);overflow:hidden;margin:.35em 0 0;}',
        '.har-bar-fill{height:100%;border-radius:1em;background:' + BLUE + ';transition:width .6s ease;}',
        '.har-bar-ok .har-bar-fill{background:rgba(34,160,90,.95);}',
        '.har-bar-bad .har-bar-fill{background:rgba(220,70,60,.95);}',
        '.har-bar-wait .har-bar-fill{background:rgba(220,150,30,.95);}',
        '.har-rq{display:flex;flex-direction:column;overflow:hidden;}',
        '.har-rq-main{display:flex;align-items:flex-start;width:100%;padding:.7em;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;border-radius:.8em;-webkit-tap-highlight-color:transparent;}',
        '.har-rq-who{font-size:.75em;opacity:.55;margin-top:.45em;}',
        '.har-pill{display:inline-block;font-size:.72em;font-weight:600;padding:.2em .65em;border-radius:1em;background:rgba(255,255,255,.12);}',
        '.har-st-ok{background:rgba(34,160,90,.85);}',
        '.har-st-bad{background:rgba(220,70,60,.85);}',
        '.har-st-wait{background:rgba(220,150,30,.85);}',
        '.har-st-busy{background:rgba(0,164,220,.75);}',
        '.har-rq-acts{display:flex;flex-wrap:wrap;padding:0 .7em .7em 5.8em;}',
        '.har-rq-acts .har-btn{width:auto;padding:.45em 1em;margin:0 .45em 0 0;font-size:.78em;}',
        '.har-recent{margin:-.6em 0 1.4em;}',
        '.har-recent summary{cursor:pointer;opacity:.75;font-size:.9em;padding:.4em 0;border-radius:.3em;}',
        '.har-recent .har-dl-grid{margin-top:.6em;}',
        '.har-filter{margin-bottom:.6em;}',
        '.har-page{display:block;width:70em;max-height:92vh;padding:1em 1.5em;}',
        '.har-page .har-act{padding-top:0;}',
        '.har-page .har-act-head{padding-right:3em;}',
        '@media (hover:hover){.har-rq-main:hover{background:rgba(255,255,255,.05);}}',
        '.har-rq-main:focus,.har-recent summary:focus{outline:none;}',
        '.har-rq-main:focus-visible,.layout-tv .har-rq-main:focus,.har-recent summary:focus-visible,.layout-tv .har-recent summary:focus{box-shadow:inset 0 0 0 .18em ' + BLUE + ';}',
        '@media (max-width:600px){.har-dl,.har-rq{flex-basis:100%;max-width:none;}.har-thumb{flex-basis:3.4em;width:3.4em;height:5.1em;margin-right:.75em;}.har-rq-acts{padding-left:4.85em;}.har-page{width:100%;padding:1em;}.har-act-head h2{font-size:1.35em;}}',
        '.layout-tv .har-dl,.layout-tv .har-rq{flex-basis:26em;max-width:36em;}',
        /* Calendar tab */
        '.har-cal-day{margin:0 0 1.3em;}',
        '.har-cal-day h3{font-size:1.05em;font-weight:600;margin:0 0 .6em;opacity:.9;}',
        '.har-cal-day.har-today h3{color:#4fc3f7;opacity:1;}',
        '.har-cal{flex:1 1 22em;max-width:34em;display:flex;align-items:flex-start;margin:0 .4em .8em;padding:.7em;box-sizing:border-box;border:0;border-radius:.8em;background:rgba(255,255,255,.06);color:inherit;font:inherit;text-align:left;cursor:pointer;-webkit-tap-highlight-color:transparent;}',
        '.har-cal.har-past{opacity:.6;}',
        '.har-cal:focus{outline:none;}',
        '.har-cal:focus-visible,.layout-tv .har-cal:focus{box-shadow:inset 0 0 0 .18em ' + BLUE + ';opacity:1;}',
        '@media (hover:hover){.har-cal:hover{background:rgba(255,255,255,.1);}}',
        '.har-wide{flex:0 0 8.6em;width:8.6em;height:4.85em;border-radius:.45em;overflow:hidden;background:rgba(255,255,255,.08);margin-right:.9em;display:flex;align-items:center;justify-content:center;font-size:1.3em;font-weight:700;}',
        '.har-wide span{opacity:.5;}',
        '.har-wide img{width:100%;height:100%;object-fit:cover;display:block;}',
        '.har-cal-body{flex:1;min-width:0;}',
        '.har-cal-line{font-size:.78em;opacity:.6;margin:.1em 0 .4em;}',
        '@media (max-width:600px){.har-cal{flex-basis:100%;max-width:none;}.har-wide{flex-basis:6.4em;width:6.4em;height:3.6em;margin-right:.75em;}}',
        '.layout-tv .har-cal{flex-basis:26em;max-width:36em;}',
        /* Download progress on Jellyfin posters and title pages */
        '.har-cprog{position:absolute;left:0;right:0;bottom:0;z-index:3;padding:1.2em .45em .4em;background:linear-gradient(rgba(0,0,0,0),rgba(0,0,0,.85));color:#fff;font-size:.7em;font-weight:600;pointer-events:none;text-shadow:0 1px 2px rgba(0,0,0,.6);}',
        '.har-cprog .har-bar{height:.4em;margin-top:.3em;}',
        '.har-dmeta{display:flex;flex-wrap:wrap;align-items:center;margin:.1em 0 .9em;font-size:.92em;}',
        '.har-dmeta > *{margin:0 1.2em .4em 0;}',
        '.har-dprog{min-width:14em;max-width:24em;flex:0 1 20em;}',
        '.har-dprog .har-dl-line{margin-top:0;}',
        '.har-hlink{color:#4fc3f7;text-decoration:none;padding:.25em .1em;border-radius:.3em;}',
        '.har-hlink:hover{text-decoration:underline;}',
        '.har-hlink:focus{outline:none;}',
        '.har-hlink:focus-visible,.layout-tv .har-hlink:focus{box-shadow:0 0 0 .15em #fff;}',
        /* Report a problem */
        '.har-report{display:block;width:32em;}',
        '.har-report h3{font-size:1.35em;font-weight:700;margin:0 2em .2em 0;}',
        '.har-text{display:block;width:100%;box-sizing:border-box;min-height:5.5em;resize:vertical;background:#22262f;color:#fff;border:1px solid rgba(255,255,255,.15);border-radius:.5em;padding:.6em .7em;font:inherit;font-size:.9em;margin:.3em 0 1em;}',
        '.har-text:focus{outline:none;border-color:' + BLUE + ';box-shadow:0 0 0 .12em ' + BLUE + ';}',
        '.har-pb-note{font-size:.8em;opacity:.75;margin-top:.35em;white-space:normal;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;}',
        '.har-pb-reply{font-size:.78em;opacity:.65;margin-top:.3em;font-style:italic;}',
        '@media (max-width:600px){.har-report{width:100%;}}',
        '@media (prefers-reduced-motion:reduce){.har-bar-fill{transition:none;}}',
        '@media (prefers-reduced-motion:reduce){.har-poster,.har-btn,.har-overlay,.har-modal{transition:none;animation:none;}.har-poster:hover,.har-poster:focus-visible,.layout-tv .har-poster:focus,.layout-tv .har-btn:focus{transform:none;}}'
    ].join('');

    function addStyle() {
        if (document.getElementById('holyarrs-requests-style')) return;
        var s = document.createElement('style');
        s.id = 'holyarrs-requests-style';
        s.textContent = css;
        document.head.appendChild(s);
    }

    function api() { return window.ApiClient; }

    /* ---------- devices ---------- */

    // Jellyfin puts layout-tv / layout-mobile / layout-desktop on <html>.
    function isTv() { return document.documentElement.classList.contains('layout-tv'); }
    function isTouch() {
        return document.documentElement.classList.contains('layout-mobile') ||
            (window.matchMedia && window.matchMedia('(hover: none)').matches);
    }
    function tapWord() { return isTv() ? 'Select' : isTouch() ? 'Tap' : 'Click'; }

    function focusEl(e) {
        if (!e) return;
        try { e.focus({ preventScroll: !isTv() }); } catch (x) { e.focus(); }
    }

    // Remote "Back" keys on webOS (461), Tizen (10009) and others, plus Escape.
    function isBackKey(e) {
        var k = e.key, c = e.keyCode;
        if (k === 'Escape' || k === 'GoBack' || k === 'BrowserBack' || k === 'XF86Back' || c === 27 || c === 461 || c === 10009) return true;
        if (k === 'Backspace' || c === 8) {
            var t = e.target, tag = t && t.tagName;
            return !(tag === 'INPUT' && /^(text|search|email|url|password|number)$/i.test(t.type)) && tag !== 'TEXTAREA' && !(t && t.isContentEditable);
        }
        return false;
    }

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

    // Jellyfin 12 has no AMD "toast" module any more, so draw our own (announced to screen readers).
    function toast(text, onClick, ms) {
        var old = document.querySelector('.har-toast');
        if (old) old.remove();
        var t = el(onClick ? 'button' : 'div', 'har-toast', text);
        t.setAttribute('role', 'status');
        t.setAttribute('aria-live', 'polite');
        t.style.cssText = 'position:fixed;left:50%;bottom:2em;transform:translateX(-50%);max-width:90vw;box-sizing:border-box;background:rgba(20,20,20,.94);color:#fff;border:0;padding:.85em 1.3em;border-radius:.6em;z-index:99999;font:inherit;font-size:.95em;text-align:left;box-shadow:0 .4em 1.2em rgba(0,0,0,.45);' + (onClick ? 'cursor:pointer;' : '');
        if (onClick) { t.type = 'button'; t.onclick = function () { t.remove(); onClick(); }; }
        document.body.appendChild(t);
        setTimeout(function () { t.remove(); }, ms || 3500);
    }

    function openInJellyfin(id) {
        closeModal(true);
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
        var p = el('button', 'har-poster');
        p.type = 'button';
        p.setAttribute('aria-label', (item.name || 'Unknown') + (item.year ? ' (' + item.year + ')' : '') + (BADGES[item.status] ? ', ' + BADGES[item.status] : ''));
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
        p.addEventListener('click', function () { openModal(item, function () { refreshCard(); }, p); });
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
                btn.onclick = function () { openModal(item, refreshCard, btn); };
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
            .then(function (res) {
                item.status = 'requested';
                forgetCaches();
                toast(res && res.held ? 'Sent ' + item.name + ' to an admin for approval.'
                    : (extra && extra.libraryFolderId !== undefined ? 'Added ' : 'Requested ') + item.name + '. HolyArrs is on it.');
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
        // focuscontainer-x keeps Jellyfin's left/right remote navigation inside the row, like its own rows.
        var row = el('div', 'har-row focuscontainer-x');
        items.forEach(function (it) { row.appendChild(card(it)); });
        // Keep the focused card in view when moving with a remote or keyboard.
        row.addEventListener('focusin', function (e) {
            var cardEl = e.target.closest && e.target.closest('.har-card');
            if (!cardEl) return;
            var left = cardEl.offsetLeft - (row.clientWidth - cardEl.offsetWidth) / 2;
            if (isTv()) {
                try { row.scrollTo({ left: left, behavior: 'smooth' }); } catch (x) { row.scrollLeft = left; }
            }
        });
        sec.appendChild(row);
        return true;
    }

    /* ---------- modal with season picker ---------- */

    var modalEl = null;
    var modalOpener = null;
    var savedOverflow = null;

    function closeModal(noRestore) {
        if (!modalEl) return;
        if (noRestore === true) modalOpener = null;
        modalEl.remove();
        modalEl = null;
        window.removeEventListener('keydown', onKey, true);
        if (savedOverflow !== null) { document.documentElement.style.overflow = savedOverflow; savedOverflow = null; }
        var back = modalOpener;
        modalOpener = null;
        // Give focus back to the card the window came from, so a remote doesn't lose its place.
        if (back && document.body.contains(back)) focusEl(back);
    }

    function focusables() {
        if (!modalEl) return [];
        var all = modalEl.querySelectorAll('button, select, input, summary, [tabindex]:not([tabindex="-1"])');
        var out = [];
        for (var i = 0; i < all.length; i++) {
            if (!all[i].disabled && all[i].offsetParent !== null) out.push(all[i]);
        }
        return out;
    }

    // Runs before Jellyfin's own key handling (window, capture phase).
    function onKey(e) {
        if (!modalEl) return;
        if (isBackKey(e)) {
            e.preventDefault();
            e.stopImmediatePropagation();
            closeModal();
            return;
        }
        var t = e.target;
        // TV remotes send Enter for OK; checkboxes only toggle on Space by default.
        if ((e.key === 'Enter' || e.keyCode === 13) && t && t.tagName === 'INPUT' && t.type === 'checkbox' && modalEl.contains(t)) {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (!t.disabled) t.click();
            return;
        }
        // Keep Tab inside the window.
        if (e.key === 'Tab') {
            var f = focusables();
            if (!f.length) return;
            var i = f.indexOf(document.activeElement);
            if (e.shiftKey && (i <= 0)) { e.preventDefault(); focusEl(f[f.length - 1]); }
            else if (!e.shiftKey && (i === -1 || i === f.length - 1)) { e.preventDefault(); focusEl(f[0]); }
        }
    }

    // Put focus on the main action once the window has content (remote and keyboard users start there).
    function focusPrimary(preferred) {
        if (!modalEl) return;
        if (preferred && !preferred.disabled && preferred.offsetParent !== null) { focusEl(preferred); return; }
        var f = focusables().filter(function (x) { return !x.classList.contains('har-close'); });
        focusEl(f[0] || modalEl.querySelector('.har-close'));
    }

    function openModal(item, onChange, opener) {
        closeModal();
        addStyle();
        modalOpener = opener || document.activeElement;
        var ov = el('div', 'har-overlay');
        // focuscontainer keeps Jellyfin's remote navigation inside the window.
        var m = el('div', 'har-modal focuscontainer');
        m.setAttribute('role', 'dialog');
        m.setAttribute('aria-modal', 'true');
        m.setAttribute('aria-labelledby', 'har-mtitle');
        ov.appendChild(m);
        ov.addEventListener('click', function (e) { if (e.target === ov) closeModal(); });
        var x = el('button', 'har-close', '✕');
        x.type = 'button';
        x.setAttribute('aria-label', 'Close');
        x.addEventListener('click', function () { closeModal(); });
        m.appendChild(x);

        var mp = el('div', 'har-mposter');
        if (item.poster) { var img = el('img'); img.src = item.poster; img.alt = ''; mp.appendChild(img); }
        m.appendChild(mp);
        var body = el('div', 'har-mbody');
        m.appendChild(body);
        var h = el('h3', null, item.name || 'Unknown');
        h.id = 'har-mtitle';
        body.appendChild(h);
        var meta = el('div', 'har-mmeta', (item.kind === 'show' ? 'Show' : 'Movie') + (item.year ? ' · ' + item.year : ''));
        body.appendChild(meta);
        if (item.overview) body.appendChild(el('p', 'har-over', item.overview));
        var area = el('div');
        body.appendChild(area);

        document.body.appendChild(ov);
        modalEl = ov;
        // Stop the page behind from scrolling (phones especially).
        savedOverflow = document.documentElement.style.overflow;
        document.documentElement.style.overflow = 'hidden';
        window.addEventListener('keydown', onKey, true);
        focusEl(x); // something inside the window has focus right away; the main action takes it once loaded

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
            focusPrimary(open);
            return;
        }
        var b = el('button', 'har-btn');
        b.type = 'button';
        actions.appendChild(b);
        if (item.status === 'blocked') { b.textContent = 'Not allowed'; b.disabled = true; focusPrimary(); return; }
        if (item.status === 'requested') { b.textContent = 'Already requested'; b.disabled = true; focusPrimary(); return; }
        b.textContent = 'Request movie';
        var opts = optionsBlock('movie', false);
        area.insertBefore(opts.node, actions);
        b.classList.add('har-go');
        focusPrimary(b);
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
            if (o.note) wrap.appendChild(el('p', 'har-rules', o.note));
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
                focusPrimary();
                return;
            }

            var picked = {};
            var boxes = [];
            var tools = el('div', 'har-tools');
            var selectAll = el('button', 'har-link', 'Select all missing');
            selectAll.type = 'button';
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
                cb.addEventListener('focus', function () {
                    // Ring only for remotes and keyboards, not after a tap or click.
                    var ring = isTv();
                    if (!ring) { try { ring = cb.matches(':focus-visible'); } catch (x) { ring = !isTouch(); } }
                    if (ring) row.classList.add('har-focus');
                });
                cb.addEventListener('blur', function () { row.classList.remove('har-focus'); });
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
            var firstOpen = boxes.filter(function (b) { return b.n !== 0; })[0] || boxes[0];
            focusPrimary(firstOpen ? firstOpen.cb : (go.style.display === 'none' ? (open || null) : go));

            go.onclick = function () {
                var body = { kind: 'show', tmdbId: item.tmdbId, name: item.name, poster: item.poster };
                if (future.checked) body.futureOnly = true;
                else if (seasons.length) body.seasons = chosen();
                var extra = opts ? opts.get() : {};
                merge(body, extra);
                go.disabled = true;
                go.classList.remove('har-go');
                go.textContent = 'Sending…';
                request('POST', 'HolyArrsRequests/Ask', body).then(function (res) {
                    forgetCaches();
                    var what = future.checked ? 'new episodes of ' + item.name
                        : body.seasons ? item.name + ' (' + body.seasons.map(seasonName).join(', ') + ')' : item.name;
                    toast(res && res.held ? 'Sent ' + what + ' to an admin for approval.'
                        : (extra.libraryFolderId !== undefined ? 'Added ' : 'Requested ') + what + '. HolyArrs is on it.');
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
            focusPrimary();
        });
    }

    /* ---------- Requests tab: downloads and requests from HolyArrs ---------- */

    var views = [];          // mounted Requests views, refreshed while visible
    var tabRegistered = false;
    var calRegistered = false;
    var info = null;         // what the server allows: calendar, poster progress, admin link
    var fallbackButton = false;
    var startedAt = Date.now();

    function pct(p) { return Math.max(0, Math.min(100, Math.round((p || 0) * 100))); }

    function fmtSpeed(b) {
        if (!b) return '';
        if (b >= 1048576) return (b / 1048576).toFixed(b >= 10485760 ? 0 : 1) + ' MB/s';
        return Math.max(1, Math.round(b / 1024)) + ' KB/s';
    }

    function fmtSize(b) {
        if (!b) return '';
        if (b >= 1073741824) return (b / 1073741824).toFixed(1) + ' GB';
        return Math.round(b / 1048576) + ' MB';
    }

    function fmtEta(s) {
        if (!s || s < 0 || !isFinite(s)) return '';
        if (s < 60) return 'under a minute left';
        var m = Math.round(s / 60);
        if (m < 60) return m + ' min left';
        var h = Math.floor(m / 60);
        if (h < 48) return h + ' h ' + (m % 60 < 10 ? '0' : '') + (m % 60) + ' min left';
        return Math.round(h / 24) + ' days left';
    }

    function ago(iso) {
        var t = iso ? Date.parse(iso) : NaN;
        if (isNaN(t)) return '';
        var s = Math.max(0, (Date.now() - t) / 1000);
        if (s < 60) return 'just now';
        if (s < 3600) return Math.floor(s / 60) + ' min ago';
        if (s < 86400) return Math.floor(s / 3600) + ' h ago';
        var d = Math.floor(s / 86400);
        return d === 1 ? 'yesterday' : d < 30 ? d + ' days ago' : new Date(t).toLocaleDateString();
    }

    // HolyArrs ask state (plus its live download) -> what the person sees.
    function requestStatus(r) {
        if (r.state === 'available') return { text: 'Ready to watch', cls: 'har-st-ok', group: 'ready' };
        if (r.state === 'turned_down') return { text: 'Turned down', cls: 'har-st-bad', group: 'declined' };
        if (r.state === 'asked') return { text: 'Waiting for approval', cls: 'har-st-wait', group: 'waiting' };
        if (r.download) {
            var p = r.download.phase;
            var text = p === 'downloading' ? 'Downloading ' + pct(r.download.progress) + '%'
                : p === 'importing' || p === 'waiting_to_import' ? 'Adding to library'
                : r.download.label || 'Downloading';
            return { text: text, cls: p === 'stalled' || p === 'import_refused' || p === 'needs_a_decision' ? 'har-st-wait' : 'har-st-busy', group: 'progress' };
        }
        if (r.state === 'approved') return { text: 'Approved · looking for a release', cls: 'har-st-busy', group: 'progress' };
        return { text: r.stateLabel || r.state, cls: '', group: 'progress' };
    }

    // Some HolyArrs names already end in "(2026)"; don't add the year twice.
    function nameYear(name, year) {
        name = name || 'Unknown';
        return year && name.indexOf('(' + year + ')') < 0 ? name + ' (' + year + ')' : name;
    }

    function thumb(src, name) {
        var t = el('div', 'har-thumb');
        if (src) { var i = el('img'); i.loading = 'lazy'; i.alt = ''; i.src = src; t.appendChild(i); }
        else t.appendChild(el('span', null, (name || '?').charAt(0).toUpperCase()));
        return t;
    }

    function bar(progress, cls) {
        var b = el('div', 'har-bar' + (cls ? ' ' + cls : ''));
        var f = el('div', 'har-bar-fill');
        f.style.width = pct(progress) + '%';
        b.appendChild(f);
        b.setAttribute('role', 'progressbar');
        b.setAttribute('aria-valuenow', String(pct(progress)));
        b.setAttribute('aria-valuemin', '0');
        b.setAttribute('aria-valuemax', '100');
        return b;
    }

    function jellyfinPoster(id) {
        try { return api().getUrl('Items/' + id + '/Images/Primary', { maxHeight: 360, quality: 90 }); } catch (e) { return null; }
    }

    function downloadCard(d) {
        // Opens the title in Jellyfin when it is there.
        var c = el(d.jellyfinId ? 'button' : 'div', 'har-dl');
        if (d.jellyfinId) {
            c.type = 'button';
            c.classList.add('har-dl-link');
            c.onclick = function () { openInJellyfin(d.jellyfinId); };
        }
        c.appendChild(thumb(d.poster || (d.jellyfinId ? jellyfinPoster(d.jellyfinId) : null), d.title));
        var b = el('div', 'har-dl-body');
        b.appendChild(el('div', 'har-dl-title', nameYear(d.title, d.year)));
        if (d.covers) b.appendChild(el('div', 'har-dl-sub', d.covers));
        var failed = d.phase === 'failed';
        var finished = d.phase === 'done';
        b.appendChild(bar(finished ? 1 : d.progress, failed ? 'har-bar-bad' : finished ? 'har-bar-ok' : d.phase === 'stalled' || d.phase === 'paused' ? 'har-bar-wait' : ''));
        var line = [];
        if (!finished && !failed) {
            line.push((d.phase === 'downloading' ? pct(d.progress) + '%' : d.label || d.phase));
            if (d.speed) line.push(fmtSpeed(d.speed));
            if (d.etaSeconds) line.push(fmtEta(d.etaSeconds));
            if (d.size) line.push(fmtSize(d.size));
        } else {
            line.push(d.label || (failed ? 'Failed' : 'Done'));
            if (d.finishedAt) line.push(ago(d.finishedAt));
        }
        b.appendChild(el('div', 'har-dl-line', line.join(' · ')));
        if (d.text && (failed || d.phase === 'stalled' || d.phase === 'needs_a_decision' || d.phase === 'import_refused')) b.appendChild(el('div', 'har-dl-note', d.text));
        c.appendChild(b);
        return c;
    }

    function requestCard(r, view) {
        var st = requestStatus(r);
        var c = el('div', 'har-rq');
        var main = el('button', 'har-rq-main');
        main.type = 'button';
        main.appendChild(thumb(r.poster, r.name));
        var b = el('div', 'har-rq-body');
        b.appendChild(el('div', 'har-rq-title', nameYear(r.name, r.year)));
        var meta = [r.kind === 'show' ? 'Show' : 'Movie'];
        if (r.futureOnly) meta.push('New episodes');
        else if (r.seasons) meta.push(r.seasons.charAt(0).toUpperCase() + r.seasons.slice(1));
        if (r.quality) meta.push(r.quality);
        b.appendChild(el('div', 'har-rq-meta', meta.join(' · ')));
        b.appendChild(el('span', 'har-pill ' + st.cls, st.text));
        if (r.download && r.download.phase === 'downloading') b.appendChild(bar(r.download.progress));
        var who = [];
        if (r.askedAt) who.push('Asked ' + ago(r.askedAt));
        if (view.data && view.data.scope === 'all' && r.askedBy) who.push('by ' + r.askedBy);
        if (who.length) b.appendChild(el('div', 'har-rq-who', who.join(' ')));
        main.appendChild(b);
        main.setAttribute('aria-label', (r.name || 'Unknown') + ', ' + st.text);
        main.onclick = function () {
            if (r.jellyfinId) { openInJellyfin(r.jellyfinId); return; }
            openModal({ kind: r.kind, tmdbId: r.tmdbId, name: r.name, year: r.year, poster: r.poster, status: 'requested' },
                function () { loadView(view, true); }, main);
        };
        c.appendChild(main);

        var acts = el('div', 'har-rq-acts');
        function act(label, cls, fn) {
            var a = el('button', 'har-btn ' + (cls || ''), label);
            a.type = 'button';
            a.onclick = function () {
                a.disabled = true;
                fn().then(function () { forgetCaches(); loadView(view, true); })
                    .catch(function (e) { a.disabled = false; if (!e.quiet) toast(e.message); });
            };
            acts.appendChild(a);
            return a;
        }
        var path = r.actionPath || ('Requests/' + r.id);
        if (r.canDecide) {
            act('Approve', 'har-go', function () { return request('POST', 'HolyArrsRequests/' + path + '/Decide?approve=true').then(function () { toast('Approved ' + r.name + '.'); }); });
            act('Turn down', '', function () { return request('POST', 'HolyArrsRequests/' + path + '/Decide?approve=false').then(function () { toast('Turned down ' + r.name + '.'); }); });
        }
        if (r.canCancel) {
            var label = r.state === 'asked' ? 'Cancel request' : 'Remove request';
            act(label, '', function () {
                var msg = r.state === 'asked' ? 'Cancel the request for ' + r.name + '?'
                    : r.held ? 'Remove the turned-down request for ' + r.name + '?'
                    : 'Remove the request for ' + r.name + '? Files already downloaded stay.';
                if (!window.confirm(msg)) return Promise.reject({ quiet: true });
                return request('POST', 'HolyArrsRequests/' + path + '/Cancel').then(function () { toast('Request removed.'); });
            });
        }
        if (acts.children.length) c.appendChild(acts);
        return c;
    }

    var FILTERS = [['all', 'All'], ['waiting', 'Waiting'], ['progress', 'In progress'], ['ready', 'Ready'], ['declined', 'Turned down']];

    function renderView(view) {
        var root = view.root;
        var d = view.data;
        root.innerHTML = '';
        var head = el('div', 'har-act-head');
        head.appendChild(el('h2', null, 'Requests'));
        var tools = el('div', 'har-act-tools');
        if (d && d.isAdmin) {
            var seg = el('div', 'har-seg');
            [['mine', 'Mine'], ['all', 'Everyone']].forEach(function (o) {
                var s = el('button', 'har-chip' + (view.scope === o[0] ? ' har-on' : ''), o[1]);
                s.type = 'button';
                s.setAttribute('aria-pressed', view.scope === o[0] ? 'true' : 'false');
                s.onclick = function () { if (view.scope !== o[0]) { view.scope = o[0]; loadView(view, true); } };
                seg.appendChild(s);
            });
            tools.appendChild(seg);
        }
        var rf = el('button', 'har-chip har-refresh', 'Refresh');
        rf.type = 'button';
        rf.onclick = function () { loadView(view, true); };
        tools.appendChild(rf);
        head.appendChild(tools);
        root.appendChild(head);

        if (view.error && !d) { root.appendChild(el('div', 'har-msg', view.error)); return; }
        if (!d) { root.appendChild(el('div', 'har-msg', 'Loading…')); return; }

        // Downloading now
        var s1 = el('section', 'har-act-sec');
        s1.appendChild(el('h3', null, 'Downloading now'));
        if (d.downloads.length) {
            var g = el('div', 'har-dl-grid');
            d.downloads.forEach(function (x) { g.appendChild(downloadCard(x)); });
            s1.appendChild(g);
        } else {
            s1.appendChild(el('div', 'har-msg', 'Nothing is downloading right now.'));
        }
        root.appendChild(s1);

        if (d.recent && d.recent.length) {
            var det = el('details', 'har-recent');
            if (view.recentOpen) det.open = true;
            det.addEventListener('toggle', function () { view.recentOpen = det.open; });
            det.appendChild(el('summary', null, 'Finished in the last 2 days (' + d.recent.length + ')'));
            var g2 = el('div', 'har-dl-grid');
            d.recent.forEach(function (x) { g2.appendChild(downloadCard(x)); });
            det.appendChild(g2);
            root.appendChild(det);
        }

        // Problems: first while something is open, else after the requests.
        var pb = problemsSection(view);
        var pbFirst = pb && view.problems.open > 0;
        if (pbFirst) root.appendChild(pb);

        // Requests
        var s2 = el('section', 'har-act-sec');
        s2.appendChild(el('h3', null, d.scope === 'all' ? 'All requests' : 'My requests'));
        var counts = { all: d.requests.length, waiting: 0, progress: 0, ready: 0, declined: 0 };
        d.requests.forEach(function (r) { counts[requestStatus(r).group]++; });
        var chips = el('div', 'har-chips har-filter');
        FILTERS.forEach(function (f) {
            if (f[0] !== 'all' && !counts[f[0]]) return;
            var c = el('button', 'har-chip' + (view.filter === f[0] ? ' har-on' : ''), f[1] + ' ' + counts[f[0]]);
            c.type = 'button';
            c.onclick = function () { view.filter = f[0]; renderView(view); };
            chips.appendChild(c);
        });
        if (d.requests.length) s2.appendChild(chips);
        var list = d.requests.filter(function (r) { return view.filter === 'all' || requestStatus(r).group === view.filter; });
        if (!counts[view.filter] && view.filter !== 'all') { view.filter = 'all'; list = d.requests; }
        if (list.length) {
            var g3 = el('div', 'har-rq-grid');
            list.forEach(function (r) { g3.appendChild(requestCard(r, view)); });
            s2.appendChild(g3);
        } else {
            s2.appendChild(el('div', 'har-msg', d.scope === 'all' ? 'No requests yet.'
                : 'You haven\'t requested anything yet. Search for a movie or show and choose "Request".'));
        }
        root.appendChild(s2);
        if (pb && !pbFirst) root.appendChild(pb);
    }

    function loadView(view, now) {
        if (view.loading) return;
        view.loading = true;
        view.lastLoad = Date.now();
        var problems = request('GET', 'HolyArrsRequests/Problems').catch(function () { return null; });
        request('GET', 'HolyArrsRequests/Activity' + (view.scope ? '?scope=' + view.scope : '')).then(function (d) {
            return problems.then(function (p) { view.problems = p; return d; });
        }).then(function (d) {
            view.loading = false;
            view.error = null;
            view.data = d;
            view.scope = d.scope;
            // Keep the remote's place: re-focus the same control after redrawing.
            var a = document.activeElement;
            var hadFocus = a && view.root.contains(a);
            var key = hadFocus ? (a.textContent || '') + '|' + a.className : null;
            renderView(view);
            if (hadFocus) {
                var same = [].filter.call(view.root.querySelectorAll('button'), function (b) { return (b.textContent || '') + '|' + b.className === key; })[0];
                focusEl(same || view.root.querySelector('button'));
            }
        }).catch(function (e) {
            view.loading = false;
            view.error = 'Could not load requests: ' + e.message;
            if (!view.data) renderView(view);
        });
    }

    function mountView(container) {
        addStyle();
        var root = el('div', 'har-act');
        container.appendChild(root);
        // No scope at first: the server picks (everyone for admins, own requests for members).
        var view = { root: root, scope: '', filter: 'all', data: null, lastLoad: 0, loading: false };
        views.push(view);
        renderView(view);
        loadView(view, true);
        return view;
    }

    function viewVisible(v) { return document.body.contains(v.root) && v.root.offsetParent !== null; }

    // Refresh visible views: every 5 s while something downloads, otherwise every 30 s.
    function tickViews() {
        views = views.filter(function (v) { return document.body.contains(v.root); });
        if (document.hidden) return;
        views.forEach(function (v) {
            if (!viewVisible(v)) return;
            var busy = v.data && v.data.downloads && v.data.downloads.length;
            if (Date.now() - v.lastLoad > (busy ? 5000 : 30000)) loadView(v);
        });
        calViews = calViews.filter(function (v) { return document.body.contains(v.root); });
        calViews.forEach(function (v) { if (viewVisible(v) && Date.now() - v.lastLoad > 900000) loadCalendar(v); });
    }

    // Prefer a real Home tab next to Home and Favorites, through Jellyfin Enhanced's tab API.
    function ensureRequestsTab() {
        if (tabRegistered) { ensureCalendarTab(window.JellyfinEnhanced); return; }
        var je = window.JellyfinEnhanced;
        if (je && je.nativeTabs && typeof je.nativeTabs.register === 'function') {
            je.nativeTabs.register('holyarrs-requests', 'Requests', function (panel) {
                var wrap = el('div', 'har-act-wrap padded-left padded-right');
                panel.appendChild(wrap);
                mountView(wrap);
            }, 'download');
            tabRegistered = true;
        }
        if (tabRegistered) { ensureCalendarTab(je); return; }
        // Without Jellyfin Enhanced: header buttons that open the same views.
        if (!fallbackButton && info && Date.now() - startedAt > 12000) addHeaderButton();
    }

    function ensureCalendarTab(je) {
        if (calRegistered || !info || !info.calendar) return;
        calRegistered = true;
        je.nativeTabs.register('holyarrs-calendar', 'Calendar', function (panel) {
            var wrap = el('div', 'har-act-wrap padded-left padded-right');
            panel.appendChild(wrap);
            mountCalendar(wrap);
        }, 'calendar_month');
    }

    function addHeaderButton() {
        var right = document.querySelector('.headerRight');
        if (!right) return;
        if (right.querySelector('.har-hdr-btn')) { fallbackButton = true; return; }
        if (info.calendar) right.insertBefore(headerButton('Calendar', 'calendar_month', function () { openPage('Calendar', mountCalendar); }), right.firstChild);
        right.insertBefore(headerButton('Requests', 'download', function () { openPage('Requests', mountView); }), right.firstChild);
        fallbackButton = true;
    }

    function headerButton(label, icon, fn) {
        var b = el('button', 'headerButton headerButtonRight paper-icon-button-light har-hdr-btn');
        b.type = 'button';
        b.title = label;
        b.setAttribute('aria-label', label);
        var s = el('span', 'material-icons ' + icon, null);
        s.setAttribute('aria-hidden', 'true');
        b.appendChild(s);
        b.onclick = fn;
        return b;
    }

    function openPage(label, mount) {
        closeModal(true);
        addStyle();
        modalOpener = document.activeElement;
        var ov = el('div', 'har-overlay har-page-ov');
        var pg = el('div', 'har-modal har-page focuscontainer');
        pg.setAttribute('role', 'dialog');
        pg.setAttribute('aria-modal', 'true');
        pg.setAttribute('aria-label', label);
        var x = el('button', 'har-close', '✕');
        x.type = 'button';
        x.setAttribute('aria-label', 'Close');
        x.addEventListener('click', function () { closeModal(); });
        pg.appendChild(x);
        ov.appendChild(pg);
        ov.addEventListener('click', function (e) { if (e.target === ov) closeModal(); });
        document.body.appendChild(ov);
        modalEl = ov;
        savedOverflow = document.documentElement.style.overflow;
        document.documentElement.style.overflow = 'hidden';
        window.addEventListener('keydown', onKey, true);
        mount(pg);
        focusEl(x);
    }

    /* ---------- report a problem ---------- */

    var REPORT_KINDS = [['picture', 'Picture'], ['sound', 'Sound'], ['subtitles', 'Subtitles'], ['wont_play', 'Won\'t play'], ['other', 'Something else']];

    function openReportModal(target, opener) {
        closeModal(true);
        addStyle();
        modalOpener = opener || document.activeElement;
        var ov = el('div', 'har-overlay');
        var m = el('div', 'har-modal har-report focuscontainer');
        m.setAttribute('role', 'dialog');
        m.setAttribute('aria-modal', 'true');
        m.setAttribute('aria-label', 'Report a problem');
        ov.appendChild(m);
        ov.addEventListener('click', function (e) { if (e.target === ov) closeModal(); });
        var x = el('button', 'har-close', '✕');
        x.type = 'button';
        x.setAttribute('aria-label', 'Close');
        x.addEventListener('click', function () { closeModal(); });
        m.appendChild(x);
        m.appendChild(el('h3', null, 'Report a problem'));
        m.appendChild(el('div', 'har-mmeta', [target.name, target.what].filter(Boolean).join(' · ')));

        m.appendChild(el('div', 'har-flabel', 'What\'s wrong?'));
        var kinds = el('div', 'har-chips');
        kinds.setAttribute('role', 'radiogroup');
        var chosen = null;
        var send;
        REPORT_KINDS.forEach(function (k) {
            var c = el('button', 'har-chip', k[1]);
            c.type = 'button';
            c.setAttribute('role', 'radio');
            c.setAttribute('aria-checked', 'false');
            c.onclick = function () {
                chosen = k[0];
                [].forEach.call(kinds.children, function (o) { o.classList.remove('har-on'); o.setAttribute('aria-checked', 'false'); });
                c.classList.add('har-on');
                c.setAttribute('aria-checked', 'true');
                send.disabled = false;
            };
            kinds.appendChild(c);
        });
        m.appendChild(kinds);

        var lbl = el('label', 'har-flabel', 'Details (optional)');
        lbl.setAttribute('for', 'har-report-note');
        lbl.style.display = 'block';
        lbl.style.marginTop = '.8em';
        m.appendChild(lbl);
        var note = el('textarea', 'har-text');
        note.id = 'har-report-note';
        note.maxLength = 400;
        note.placeholder = target.what ? 'For example: the sound is out of sync from 12:30' : 'For example: the picture freezes after 20 minutes';
        m.appendChild(note);

        var actions = el('div', 'har-actions');
        send = el('button', 'har-btn har-go', 'Send report');
        send.type = 'button';
        send.disabled = true;
        send.onclick = function () {
            if (!chosen) return;
            send.disabled = true;
            send.textContent = 'Sending…';
            request('POST', 'HolyArrsRequests/Report', { itemId: target.itemId, kind: chosen, note: note.value }).then(function () {
                closeModal();
                toast('Thanks. Your report was sent to HolyArrs; you\'ll get a notice here when it\'s fixed.');
            }).catch(function (e) {
                send.disabled = false;
                send.textContent = 'Send report';
                toast(e.message);
            });
        };
        actions.appendChild(send);
        var cancel = el('button', 'har-btn', 'Cancel');
        cancel.type = 'button';
        cancel.onclick = function () { closeModal(); };
        actions.appendChild(cancel);
        m.appendChild(actions);

        document.body.appendChild(ov);
        modalEl = ov;
        savedOverflow = document.documentElement.style.overflow;
        document.documentElement.style.overflow = 'hidden';
        window.addEventListener('keydown', onKey, true);
        focusEl(kinds.firstChild);
    }

    /* ---------- title-page buttons: Report a problem, Request more seasons ---------- */

    function detailButton(cls, icon, label, fn) {
        var b = el('button', 'button-flat detailButton emby-button har-dbtn ' + cls);
        b.type = 'button';
        b.title = label;
        b.setAttribute('aria-label', label);
        var c = el('div', 'detailButton-content');
        var s = el('span', 'material-icons detailButton-icon ' + icon);
        s.setAttribute('aria-hidden', 'true');
        c.appendChild(s);
        b.appendChild(c);
        b.onclick = function () { fn(b); };
        return b;
    }

    // How many seasons of a show could still be requested.
    function missingSeasons(tmdb) {
        return cached('show:' + tmdb, 120000, function () {
            return request('GET', 'HolyArrsRequests/Show?tmdbId=' + encodeURIComponent(tmdb));
        }).then(function (d) {
            return (d.seasons || []).filter(function (s) { return s.number > 0 && (s.state === 'none' || s.state === 'partial'); }).length;
        });
    }

    function placeDetailButtons(page, id, it) {
        var row = page.querySelector('.mainDetailButtons');
        if (!row) return;
        [].forEach.call(row.querySelectorAll('.har-dbtn'), function (b) { if (b.getAttribute('data-for') !== id) b.remove(); });
        if (!it) return;
        if (!row.querySelector('.har-report-btn') && state.reportFor !== id) {
            state.reportFor = id;
            cached('canreport:' + id, 600000, function () { return request('GET', 'HolyArrsRequests/CanReport?itemId=' + id); }).then(function (r) {
                state.reportFor = null;
                if (!r.ok || detailsId() !== id || row.querySelector('.har-report-btn')) return;
                var rb = detailButton('har-report-btn', 'flag', 'Report a problem', function (b) {
                    openReportModal({ itemId: id, name: it.name, what: it.what }, b);
                });
                rb.setAttribute('data-for', id);
                row.appendChild(rb);
            }).catch(function () { state.reportFor = null; });
        }
        if (it.type === 'Series' && it.tmdb && info.canRequest && !row.querySelector('.har-more-btn') && state.moreFor !== id) {
            state.moreFor = id;
            missingSeasons(it.tmdb).then(function (n) {
                state.moreFor = null;
                if (!n || detailsId() !== id || row.querySelector('.har-more-btn')) return;
                var mb = detailButton('har-more-btn', 'playlist_add', 'Request more seasons (' + n + ' missing)', function (b) {
                    openModal({ kind: 'show', tmdbId: it.tmdb, name: it.name, year: it.year, poster: jellyfinPoster(id), status: 'available' },
                        function () { forgetCaches(); state.moreFor = null; var x = row.querySelector('.har-more-btn'); if (x) x.remove(); }, b);
                });
                mb.setAttribute('data-for', id);
                var report = row.querySelector('.har-report-btn');
                row.insertBefore(mb, report || null);
            }).catch(function () { state.moreFor = null; });
        }
    }

    /* ---------- notices: requests approved, turned down, ready; reports fixed ---------- */

    var notices = { at: 0, loading: false, queue: [] };

    function tickNotices() {
        if (notices.loading || Date.now() - startedAt < 8000 || Date.now() - notices.at < 60000 || document.hidden) return;
        notices.loading = true;
        request('GET', 'HolyArrsRequests/Notices').then(function (d) {
            notices.loading = false;
            notices.at = Date.now();
            (d.notices || []).forEach(function (n) { notices.queue.push(n); });
            if (!notices.toldWaiting && info && info.isAdmin && info.waitingForAdmin > 0) {
                notices.toldWaiting = true;
                var w = info.waitingForAdmin;
                notices.queue.push({ text: (w === 1 ? '1 request waits' : w + ' requests wait') + ' for your approval in the Requests tab.' });
            }
            showNextNotice();
        }).catch(function () { notices.loading = false; notices.at = Date.now(); });
    }

    function showNextNotice() {
        if (notices.showing || !notices.queue.length) return;
        notices.showing = true;
        var n = notices.queue.shift();
        toast(n.text, n.jellyfinId ? function () { openInJellyfin(n.jellyfinId); } : null, 6000);
        // Something changed: the Requests tab shows it on its next refresh.
        views.forEach(function (v) { v.lastLoad = 0; });
        setTimeout(function () { notices.showing = false; showNextNotice(); }, 6500);
    }

    /* ---------- Problems in the Requests tab ---------- */

    function problemCard(r, view) {
        var c = el('div', 'har-rq');
        var main = el('button', 'har-rq-main');
        main.type = 'button';
        main.appendChild(thumb(r.jellyfinId ? jellyfinPoster(r.jellyfinId) : null, r.name));
        var b = el('div', 'har-rq-body');
        b.appendChild(el('div', 'har-rq-title', nameYear(r.name, r.year)));
        b.appendChild(el('div', 'har-rq-meta', [r.what, r.kindLabel].filter(Boolean).join(' · ')));
        b.appendChild(el('span', 'har-pill ' + (r.state === 'fixed' ? 'har-st-ok' : 'har-st-wait'), r.state === 'fixed' ? 'Fixed' : 'Open'));
        if (r.note) b.appendChild(el('div', 'har-pb-note', r.note));
        if (r.reply) b.appendChild(el('div', 'har-pb-reply', 'Reply: ' + r.reply));
        var who = [];
        if (r.at) who.push('Reported ' + ago(r.at));
        if (r.canFix && r.reportedBy) who.push('by ' + r.reportedBy);
        b.appendChild(el('div', 'har-rq-who', who.join(' ')));
        main.appendChild(b);
        main.setAttribute('aria-label', (r.name || '') + ', ' + (r.kindLabel || '') + ', ' + (r.state === 'fixed' ? 'fixed' : 'open'));
        main.onclick = function () { if (r.jellyfinId) openInJellyfin(r.jellyfinId); };
        c.appendChild(main);
        if (r.canFix) {
            var acts = el('div', 'har-rq-acts');
            var a = el('button', 'har-btn ' + (r.state === 'fixed' ? '' : 'har-go'), r.state === 'fixed' ? 'Reopen' : 'Mark fixed');
            a.type = 'button';
            a.onclick = function () {
                var path;
                if (r.state === 'fixed') path = 'HolyArrsRequests/Problems/' + r.id + '/Reopen';
                else {
                    // TVs have no comfortable keyboard: skip the reply there.
                    var reply = isTv() ? '' : window.prompt('Mark fixed. Optional reply to ' + (r.reportedBy || 'the person who reported it') + ':', '');
                    if (reply === null) return;
                    path = 'HolyArrsRequests/Problems/' + r.id + '/Fix' + (reply ? '?reply=' + encodeURIComponent(reply) : '');
                }
                a.disabled = true;
                request('POST', path).then(function () { toast(r.state === 'fixed' ? 'Reopened.' : 'Marked fixed.'); loadView(view, true); })
                    .catch(function (e) { a.disabled = false; toast(e.message); });
            };
            acts.appendChild(a);
            c.appendChild(acts);
        }
        return c;
    }

    function problemsSection(view) {
        var p = view.problems;
        if (!p || !p.reports || !p.reports.length) return null;
        var sec = el('section', 'har-act-sec');
        var open = p.reports.filter(function (r) { return r.state !== 'fixed'; });
        var fixed = p.reports.filter(function (r) { return r.state === 'fixed'; });
        sec.appendChild(el('h3', null, (p.isAdmin ? 'Problem reports' : 'My problem reports') + (open.length ? ' (' + open.length + ' open)' : '')));
        if (open.length) {
            var g = el('div', 'har-rq-grid');
            open.forEach(function (r) { g.appendChild(problemCard(r, view)); });
            sec.appendChild(g);
        }
        if (fixed.length) {
            var det = el('details', 'har-recent');
            if (view.fixedOpen) det.open = true;
            det.addEventListener('toggle', function () { view.fixedOpen = det.open; });
            det.appendChild(el('summary', null, 'Fixed (' + fixed.length + ')'));
            var g2 = el('div', 'har-rq-grid');
            fixed.forEach(function (r) { g2.appendChild(problemCard(r, view)); });
            det.appendChild(g2);
            sec.appendChild(det);
        }
        return sec;
    }

    /* ---------- settings the server shares ---------- */

    function getInfo() {
        return cached('info', 300000, function () { return request('GET', 'HolyArrsRequests/Info'); });
    }

    /* ---------- Calendar tab ---------- */

    var calViews = [];
    var CAL_KIND = { cinema: 'In cinemas', digital: 'Digital release', physical: 'On disc' };
    var CAL_FILTERS = [['all', 'All'], ['show', 'Shows'], ['movie', 'Movies']];

    function two(n) { return (n < 10 ? '0' : '') + n; }
    function localKey(d) { return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); }

    // Episodes with an exact air time land on the viewer's own day; dates without a time stay on their air day.
    function calDay(e) {
        if (e.timed && e.date) { var t = new Date(e.date); if (!isNaN(t)) return localKey(t); }
        return e.airDay || (e.date || '').slice(0, 10);
    }

    function dayLabel(key) {
        var p = key.split('-');
        var d = new Date(+p[0], +p[1] - 1, +p[2]);
        var now = new Date();
        var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        var diff = Math.round((d - today) / 86400000);
        if (diff === 0) return 'Today';
        if (diff === 1) return 'Tomorrow';
        if (diff === -1) return 'Yesterday';
        try { return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }); } catch (x) { return d.toDateString(); }
    }

    function wide(src, name) {
        var t = el('div', 'har-wide');
        if (src) { var i = el('img'); i.loading = 'lazy'; i.alt = ''; i.src = src; t.appendChild(i); }
        else t.appendChild(el('span', null, (name || '?').charAt(0).toUpperCase()));
        return t;
    }

    function calendarCard(e, past) {
        var c = el('button', 'har-cal' + (past ? ' har-past' : ''));
        c.type = 'button';
        var img = e.image;
        if (!img && e.jellyfinId) { try { img = api().getUrl('Items/' + e.jellyfinId + '/Images/Backdrop', { maxWidth: 400, quality: 85 }); } catch (x) { /* none */ } }
        c.appendChild(wide(img || e.poster, e.name));
        var b = el('div', 'har-cal-body');
        var isEp = e.kind === 'episode';
        b.appendChild(el('div', 'har-dl-title', isEp ? (e.name || 'Unknown') : nameYear(e.name, e.year)));
        var sub = isEp ? 'S' + e.season + ' · E' + e.episode + (e.episodeName ? ' · ' + e.episodeName : '') : CAL_KIND[e.kind] || '';
        b.appendChild(el('div', 'har-rq-meta', sub));
        var line = [];
        if (e.timed && e.date) { try { line.push(new Date(e.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })); } catch (x) { /* skip */ } }
        if (e.network) line.push(e.network);
        if (e.runtime) line.push(e.runtime + ' min');
        if (line.length) b.appendChild(el('div', 'har-cal-line', line.join(' · ')));
        var have = e.state === 'in_library' || e.state === 'better_wanted';
        if (have) b.appendChild(el('span', 'har-pill har-st-ok', 'In library'));
        else if (past && e.state !== 'not_out_yet') b.appendChild(el('span', 'har-pill har-st-wait', 'Not here yet'));
        c.appendChild(b);
        c.setAttribute('aria-label', (e.name || '') + ', ' + sub + ', ' + dayLabel(calDay(e)));
        c.onclick = function () {
            var id = e.episodeJellyfinId || e.jellyfinId;
            if (id) { openInJellyfin(id); return; }
            openModal({ kind: e.titleKind, tmdbId: e.tmdbId, name: e.name, year: e.year, poster: e.poster, status: 'requested' }, null, c);
        };
        return c;
    }

    function chipButton(label, on, fn) {
        var s = el('button', 'har-chip' + (on ? ' har-on' : ''), label);
        s.type = 'button';
        s.setAttribute('aria-pressed', on ? 'true' : 'false');
        s.onclick = fn;
        return s;
    }

    function renderCalendar(cv) {
        var root = cv.root;
        var d = cv.data;
        root.innerHTML = '';
        var head = el('div', 'har-act-head');
        head.appendChild(el('h2', null, 'Calendar'));
        var tools = el('div', 'har-act-tools');
        var seg = el('div', 'har-seg');
        CAL_FILTERS.forEach(function (f) {
            seg.appendChild(chipButton(f[1], cv.filter === f[0], function () { cv.filter = f[0]; renderCalendar(cv); }));
        });
        tools.appendChild(seg);
        tools.appendChild(chipButton('Past 2 weeks', cv.past, function () { cv.past = !cv.past; renderCalendar(cv); }));
        var rf = el('button', 'har-chip', 'Refresh');
        rf.type = 'button';
        rf.onclick = function () { loadCalendar(cv); };
        tools.appendChild(rf);
        head.appendChild(tools);
        root.appendChild(head);

        if (cv.error && !d) { root.appendChild(el('div', 'har-msg', cv.error)); return; }
        if (!d) { root.appendChild(el('div', 'har-msg', 'Loading…')); return; }

        var todayKey = localKey(new Date());
        var days = {};
        var order = [];
        d.entries.forEach(function (e) {
            if (cv.filter !== 'all' && e.titleKind !== cv.filter) return;
            var k = calDay(e);
            if (!k || (!cv.past && k < todayKey)) return;
            if (!days[k]) { days[k] = []; order.push(k); }
            days[k].push(e);
        });
        order.sort();
        if (!order.length) {
            root.appendChild(el('div', 'har-msg', cv.filter === 'movie' ? 'No movie release dates in the next 45 days.'
                : cv.filter === 'show' ? 'No episodes in the next 45 days.' : 'Nothing in the next 45 days.'));
            return;
        }
        order.forEach(function (k) {
            var sec = el('section', 'har-cal-day' + (k === todayKey ? ' har-today' : ''));
            sec.appendChild(el('h3', null, dayLabel(k)));
            var g = el('div', 'har-dl-grid');
            days[k].sort(function (a, b) { return (a.date || '').localeCompare(b.date || '') || (a.name || '').localeCompare(b.name || ''); });
            days[k].forEach(function (e) { g.appendChild(calendarCard(e, k < todayKey)); });
            sec.appendChild(g);
            root.appendChild(sec);
        });
    }

    function keepFocus(root, draw) {
        var a = document.activeElement;
        var hadFocus = a && root.contains(a);
        var key = hadFocus ? (a.textContent || '') + '|' + a.className : null;
        draw();
        if (hadFocus) {
            var same = [].filter.call(root.querySelectorAll('button'), function (b) { return (b.textContent || '') + '|' + b.className === key; })[0];
            focusEl(same || root.querySelector('button'));
        }
    }

    function loadCalendar(cv) {
        if (cv.loading) return;
        cv.loading = true;
        cv.lastLoad = Date.now();
        request('GET', 'HolyArrsRequests/Calendar').then(function (d) {
            cv.loading = false;
            cv.error = null;
            cv.data = d;
            keepFocus(cv.root, function () { renderCalendar(cv); });
        }).catch(function (e) {
            cv.loading = false;
            cv.error = 'Could not load the calendar: ' + e.message;
            if (!cv.data) renderCalendar(cv);
        });
    }

    function mountCalendar(container) {
        addStyle();
        var root = el('div', 'har-act');
        container.appendChild(root);
        var cv = { root: root, filter: 'all', past: false, data: null, lastLoad: 0, loading: false };
        calViews.push(cv);
        renderCalendar(cv);
        loadCalendar(cv);
        return cv;
    }

    /* ---------- download progress on posters ---------- */

    var prog = { map: {}, at: 0, loading: false, any: false, paintedAt: 0 };

    function progText(it) {
        if (it.phase === 'downloading') {
            var t = 'Downloading ' + pct(it.progress) + '%';
            var eta = fmtEta(it.etaSeconds);
            return eta ? t + ' · ' + eta : t;
        }
        if (it.phase === 'importing' || it.phase === 'waiting_to_import') return 'Adding to library';
        return it.label || 'Downloading';
    }

    function progClass(it) {
        return it.phase === 'stalled' || it.phase === 'paused' || it.phase === 'needs_a_decision' || it.phase === 'import_refused' ? 'har-bar-wait' : '';
    }

    function paintCards() {
        var cards = document.querySelectorAll('.card[data-id]');
        for (var i = 0; i < cards.length; i++) {
            var card = cards[i];
            var it = prog.map[card.getAttribute('data-id')];
            var box = card.querySelector('.cardScalable') || card.querySelector('.cardBox');
            if (!box) continue;
            var o = box.querySelector('.har-cprog');
            if (!it) { if (o) o.remove(); continue; }
            var text = it.phase === 'downloading' ? pct(it.progress) + '%' : progText(it);
            var key = text + '|' + pct(it.progress) + '|' + it.phase;
            if (o && o.getAttribute('data-k') === key) continue;
            if (!o) { o = el('div', 'har-cprog'); o.setAttribute('aria-hidden', 'true'); box.appendChild(o); }
            o.setAttribute('data-k', key);
            o.innerHTML = '';
            o.appendChild(el('div', null, text));
            o.appendChild(bar(it.progress, progClass(it)));
        }
    }

    function tickProgress() {
        if (!info || !info.posterProgress) return;
        var hasCards = document.querySelector('.card[data-id]');
        if (!hasCards && !detailsId()) return;
        if (!prog.loading && Date.now() - prog.at > (prog.any ? 8000 : 60000)) {
            prog.loading = true;
            request('GET', 'HolyArrsRequests/Progress').then(function (d) {
                var m = {};
                (d.items || []).forEach(function (x) { m[x.jellyfinId] = x; });
                prog.map = m;
                prog.any = (d.items || []).length > 0;
                prog.at = Date.now();
                prog.loading = false;
                paintCards();
            }).catch(function () { prog.loading = false; prog.at = Date.now(); });
        }
        if (Date.now() - prog.paintedAt > 1500) { prog.paintedAt = Date.now(); paintCards(); }
    }

    /* ---------- title pages: progress line and the admin link ---------- */

    function itemInfo(id) {
        return cached('item:' + id, 600000, function () {
            var c = api();
            return c.getItem(c.getCurrentUserId(), id).then(function (item) {
                if (item.Type === 'Movie' || item.Type === 'Series') return { kind: item.Type === 'Movie' ? 'movie' : 'show', tmdb: (item.ProviderIds || {}).Tmdb, progressId: item.Id, type: item.Type, name: item.Name, year: item.ProductionYear };
                if (!item.SeriesId || (item.Type !== 'Season' && item.Type !== 'Episode')) return null;
                var what = item.Type === 'Season' ? item.Name
                    : 'S' + (item.ParentIndexNumber == null ? '?' : item.ParentIndexNumber) + ' · E' + (item.IndexNumber == null ? '?' : item.IndexNumber) + (item.Name ? ' · ' + item.Name : '');
                return c.getItem(c.getCurrentUserId(), item.SeriesId).then(function (s) {
                    return { kind: 'show', tmdb: (s.ProviderIds || {}).Tmdb, progressId: s.Id, type: item.Type, name: s.Name, year: s.ProductionYear, what: what };
                });
            });
        });
    }

    function tickDetailsExtras() {
        if (!info) return;
        var id = detailsId();
        if (!id) return;
        var page = visible(document.querySelectorAll('.itemDetailPage'));
        if (!page) return;
        var anchor = page.querySelector('.itemMiscInfo-primary');
        if (!anchor || !anchor.parentNode) return;
        itemInfo(id).then(function (it) {
            if (detailsId() !== id) return;
            placeDetailButtons(page, id, it);
            var link = it && it.tmdb && info.holyArrsWebUrl ? info.holyArrsWebUrl + '/title/' + it.kind + '/' + encodeURIComponent(it.tmdb) : null;
            var p = it && info.posterProgress ? prog.map[(it.progressId || '').replace(/-/g, '')] : null;
            var key = id + '|' + (link || '') + '|' + (p ? progText(p) + pct(p.progress) : '');
            var box = page.querySelector('.har-dmeta');
            if (box && box.getAttribute('data-k') === key) return;
            if (!link && !p) { if (box) box.remove(); return; }
            if (!box) { box = el('div', 'har-dmeta'); }
            if (box.previousSibling !== anchor) anchor.parentNode.insertBefore(box, anchor.nextSibling);
            // Follow the page's own alignment (some themes centre the title block).
            try { box.style.justifyContent = window.getComputedStyle(anchor).justifyContent || ''; } catch (x) { /* keep default */ }
            box.setAttribute('data-k', key);
            box.innerHTML = '';
            if (p) {
                var pr = el('div', 'har-dprog');
                pr.appendChild(el('div', 'har-dl-line', progText(p) + (p.covers ? ' · ' + p.covers : '')));
                pr.appendChild(bar(p.progress, progClass(p)));
                box.appendChild(pr);
            }
            if (link) {
                var a = el('a', 'har-hlink', 'Manage in HolyArrs ↗');
                a.href = link;
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
                box.appendChild(a);
            }
        }).catch(function () { /* quiet on details pages */ });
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
            var sec = rowSection(null, 'Request from HolyArrs', 'Not finding it above? ' + tapWord() + ' a title to request it, or choose seasons for a show.');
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
            var sec = rowSection(null, r[0], i === 0 ? 'Discover from HolyArrs. ' + tapWord() + ' a poster for details and seasons.' : null);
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
            var sec = rowSection(SIMILAR_ID, 'More like this to request', 'Not in your library yet. ' + tapWord() + ' a poster for details' + (isTv() ? '.' : ', or request it from here.'));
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
        if (/#\/details/i.test(hash)) { addStyle(); tickDetails(); tickDetailsExtras(); } else { state.detailsKey = null; }
        if (!info && !state.infoLoading) {
            state.infoLoading = true;
            getInfo().then(function (i) { info = i; }).catch(function () { state.infoLoading = false; });
        }
        ensureRequestsTab();
    }

    setInterval(tick, 400);
    setInterval(function () { if (api() && api().accessToken && api().accessToken()) { tickViews(); tickProgress(); tickNotices(); } }, 1000);
    window.addEventListener('hashchange', function () { closeModal(true); tick(); });
})();
