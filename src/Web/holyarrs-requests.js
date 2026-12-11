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
        /* Title, person, genre and service pages */
        '.har-br{position:fixed;top:0;left:0;right:0;bottom:0;z-index:99990;background:#101218;color:#fff;overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;animation:har-fade .15s ease-out;}',
        '.har-br-bar{position:-webkit-sticky;position:sticky;top:0;z-index:5;display:flex;align-items:center;padding:.6em 3.3%;background:linear-gradient(rgba(16,18,24,.96),rgba(16,18,24,.75));}',
        '.har-br-crumb{flex:1;min-width:0;margin:0 1em;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:.85;}',
        '.har-ibtn{width:2.6em;height:2.6em;flex:0 0 auto;border:0;border-radius:50%;background:rgba(255,255,255,.1);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;}',
        '.har-ibtn:focus{outline:none;}',
        '.har-ibtn:focus-visible,.layout-tv .har-ibtn:focus{box-shadow:0 0 0 .15em #fff;}',
        '.har-hero{position:relative;margin-top:-3.8em;}',
        '.har-hero-bg{position:absolute;top:0;left:0;right:0;height:38em;max-height:85vh;background-size:cover;background-position:center 20%;opacity:.55;}',
        '.har-hero-bg:after{content:"";position:absolute;top:0;left:0;right:0;bottom:0;background:linear-gradient(to top,#101218 2%,rgba(16,18,24,.55) 55%,rgba(16,18,24,.2));}',
        '.har-hero-in,.har-person{position:relative;display:flex;align-items:flex-start;padding:7em 3.3% 1em;}',
        '.har-person{padding-top:2em;}',
        '.har-hero-poster,.har-person-photo{flex:0 0 14em;width:14em;margin-right:2.2em;border-radius:.8em;overflow:hidden;box-shadow:0 .8em 2em rgba(0,0,0,.55);background:rgba(255,255,255,.06);}',
        '.har-hero-poster img,.har-person-photo img{width:100%;display:block;}',
        '.har-hero-body{flex:1;min-width:0;max-width:56em;}',
        '.har-h1{font-size:2.3em;font-weight:700;line-height:1.15;margin:0 0 .25em;}',
        '.har-hero-logo{display:block;max-width:22em;max-height:7em;width:auto;height:auto;}',
        '.har-facts{opacity:.75;font-size:.95em;margin:.2em 0 .7em;}',
        '.har-scores{display:flex;flex-wrap:wrap;gap:.45em;margin:-.2em 0 .9em;}',
        '.har-score{display:inline-flex;align-items:center;gap:.4em;padding:.28em .6em .28em .3em;border-radius:.45em;background:rgba(255,255,255,.09);color:inherit!important;text-decoration:none!important;font-size:.9em;white-space:nowrap;line-height:1.2;}',
        'a.har-score:hover,a.har-score:focus{background:rgba(255,255,255,.18);}',
        '.har-score b{font-weight:700;}',
        '.har-score i{font-style:normal;opacity:.6;font-size:.85em;}',
        '.har-ss{display:inline-block;min-width:1.6em;text-align:center;font-size:.72em;font-weight:800;padding:.18em .35em;border-radius:.3em;letter-spacing:.02em;}',
        '.har-ss-imdb{background:#f5c518;color:#000;}.har-ss-rt{background:#fa320a;color:#fff;}.har-ss-rot{background:#0ac855;color:#fff;}.har-ss-mc{color:#fff;}.har-ss-lb{background:#202830;color:#00e054;}.har-ss-trakt{background:#ed1c24;color:#fff;}.har-ss-tmdb{background:#01b4e4;color:#fff;}',
        '.har-cscore{opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:-.3em;}',
        '.har-tagline{font-style:italic;opacity:.7;margin:.3em 0 .6em;}',
        '.har-genres{margin:.2em 0 .3em;}',
        '.har-by{font-size:.9em;opacity:.85;margin:-.4em 0 1em;}',
        '.har-by .har-link{padding:.1em .15em;min-height:0;}',
        '.har-req{max-width:38em;}',
        '.har-links{display:flex;flex-wrap:wrap;margin:.3em 0 .6em;}',
        '.har-btn.har-lbtn{display:inline-flex;align-items:center;justify-content:center;width:auto;padding:.6em 1.2em;margin:0 .6em .6em 0;font-size:.85em;text-decoration:none;box-sizing:border-box;}',
        '.har-psec{margin-top:.5em;}',
        '.har-pcard{flex:0 0 auto;width:8.4em;margin-right:1em;text-align:center;}',
        '.har-pphoto{display:block;position:relative;width:100%;height:0;padding:100% 0 0;border:0;margin:0;border-radius:50%;overflow:hidden;background:rgba(255,255,255,.08);cursor:pointer;color:#fff;font:inherit;transition:transform .15s;}',
        '.har-pphoto img{position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;}',
        '.har-pinit{position:absolute;top:0;left:0;right:0;bottom:0;display:flex;align-items:center;justify-content:center;font-size:1.6em;opacity:.6;}',
        '.har-pphoto:focus{outline:none;}',
        '.har-pphoto:focus-visible,.layout-tv .har-pphoto:focus{box-shadow:' + RING + ';transform:scale(1.06);}',
        '.har-pcard .har-meta{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
        '.har-svcs{display:flex;flex-wrap:wrap;}',
        '.har-svc{display:flex;align-items:center;border:0;border-radius:.6em;background:rgba(255,255,255,.08);color:#fff;font:inherit;font-size:.85em;padding:.4em .9em .4em .4em;margin:0 .6em .6em 0;cursor:pointer;}',
        '.har-svc img{width:2.2em;height:2.2em;border-radius:.4em;margin-right:.6em;}',
        '.har-svc:focus{outline:none;}',
        '.har-svc:focus-visible,.layout-tv .har-svc:focus{box-shadow:0 0 0 .15em #fff;}',
        '.har-grid{display:flex;flex-wrap:wrap;margin:.6em -.5em 0;}',
        '.har-grid .har-card{margin:0 .5em 1.4em;display:flex;flex-direction:column;}',
        '.har-grid .har-card .har-btn{margin-top:auto;}',
        '.har-sub2{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:-.3em;}',
        '.har-filters{align-items:center;margin-bottom:.4em;}',
        '.har-have-count{margin-left:.4em;}',
        '.har-bio{display:-webkit-box;-webkit-line-clamp:6;-webkit-box-orient:vertical;overflow:hidden;white-space:pre-line;margin-bottom:.3em;}',
        '.har-bio.har-open{display:block;-webkit-line-clamp:unset;}',
        '.har-blist-head{padding:1.5em 3.3% 0;}',
        '.har-blist-logo{width:4em;height:4em;border-radius:.7em;display:block;margin-bottom:.6em;}',
        '.har-trailer{position:fixed;top:0;left:0;right:0;bottom:0;z-index:99995;background:rgba(0,0,0,.92);display:flex;align-items:center;justify-content:center;}',
        '.har-trailer iframe{width:92vw;height:51.75vw;max-height:86vh;max-width:152.9vh;border:0;border-radius:.4em;background:#000;}',
        '.har-admin{margin:.5em 0 1em;}',
        '.har-admin-body{padding:.6em 0 .2em;}',
        '.har-aline{font-size:.9em;margin:.2em 0;}',
        '.har-warn{color:#ffb74d;}',
        '.har-admin .har-flabel{margin-top:1em;}',
        '.har-rels{display:flex;flex-direction:column;}',
        '.har-rel{padding:.6em .7em;border-radius:.5em;background:rgba(255,255,255,.05);margin-bottom:.45em;}',
        '.har-rel-top{display:flex;align-items:flex-start;}',
        '.har-rel-top .har-pill{flex:0 0 auto;margin:.1em .6em 0 0;}',
        '.har-rel-name{font-size:.85em;word-break:break-word;}',
        '.har-rel-why{font-size:.75em;opacity:.65;margin:.2em 0 .3em;}',
        '.har-rel .har-btn.har-lbtn{margin:.3em 0 0;padding:.4em .9em;font-size:.78em;}',
        '.har-dl-box{flex:1 1 22em;max-width:34em;margin:0 .4em .8em;box-sizing:border-box;border-radius:.8em;background:rgba(255,255,255,.06);}',
        '.har-dl-box .har-dl{margin:0;max-width:none;width:100%;background:none;}',
        '.har-dl-acts{padding-top:0;}',
        '@media (max-width:600px){.har-hero-in,.har-person{padding:5em 4% 1em;flex-wrap:wrap;}.har-person{padding-top:1.2em;}.har-hero-poster,.har-person-photo{flex-basis:7.5em;width:7.5em;margin:0 1em 1em 0;}.har-hero-body{flex-basis:100%;}.har-h1{font-size:1.6em;}.har-hero-logo{max-width:14em;max-height:5em;}.har-pcard{width:6.6em;margin-right:.7em;}.har-blist-head{padding:1em 4% 0;}.har-br-bar{padding:.5em 4%;}.har-grid .har-card{width:calc(33.33% - 1em);}.har-dl-box{flex-basis:100%;max-width:none;}}',
        '.layout-tv .har-h1{font-size:2.6em;}',
        '.layout-tv .har-pcard{width:9.5em;}',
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
        '.har-rq-who{font-size:.92em;opacity:.8;margin-top:.5em;}',
        '.har-rq-who.har-who-people{display:flex;align-items:center;opacity:1;}',
        '.har-rq-who .har-askedby-text{opacity:.95;}',
        '.har-who-people b{font-weight:700;color:#fff;}',
        '.har-avs{display:inline-flex;flex:0 0 auto;margin-right:.5em;}',
        '.har-av{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;border-radius:50%;overflow:hidden;background:rgba(255,255,255,.22);color:#fff;font-weight:700;box-shadow:0 0 0 .12em rgba(0,0,0,.55);}',
        '.har-av + .har-av{margin-left:-.45em;}',
        '.har-av img{width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;}',
        '.har-av-i{line-height:1;text-transform:uppercase;}',
        '.har-person-h{display:flex;align-items:center;gap:.45em;}',
        '.har-person-n{margin-left:auto;font-size:.6em;font-weight:400;opacity:.7;}',
        '.har-chip-p{display:inline-flex;align-items:center;gap:.45em;padding-left:.35em;}',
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
        '.har-askedby{font-size:.92em;margin:.55em 0 0;text-align:left;}',
        '.har-askedby-pill{display:inline-flex;align-items:center;max-width:100%;box-sizing:border-box;padding:.3em .9em .3em .3em;border-radius:2em;background:rgba(255,255,255,.1);vertical-align:middle;}',
        '.har-askedby-text{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
        '.har-askedby-when{opacity:.6;}',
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
        '.har-sel{background:#22262f;color:#fff;border:1px solid rgba(255,255,255,.18);border-radius:2em;padding:.35em .9em;min-height:2.2em;margin:0 .45em .45em 0;font:inherit;font-size:.85em;cursor:pointer;max-width:100%;}',
        '.har-sel:focus{outline:none;border-color:' + BLUE + ';box-shadow:0 0 0 .12em ' + BLUE + ';}',
        '.har-from{margin-top:.1em;}',
        '.har-chip.har-chip-gap{margin-right:1.4em;}',
        '.har-tags .har-chip{font-size:.8em;}',
        '.har-more{display:block;margin:1.2em auto 0;}',
        '.har-reason{font-size:.8em;opacity:.8;margin-top:.3em;font-style:italic;white-space:normal;}',
        '.har-outdate{font-size:.88em;opacity:.8;margin:.1em 0 .5em;}',
        '.har-col-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.3em 1em;}',
        '.har-col-head h2{margin:0;}',
        '.har-col-head .har-btn{margin:0;}',
        '.har-wl-x{display:block;margin:.2em auto 0;font-size:.8em;}',
        '.har-home-card .har-pill{display:inline-block;margin-top:.25em;}',
        '.har-home-card.har-plain{text-align:center;}',
        '.har-home-card.har-plain .har-title{font-size:1em;color:#fff;line-height:1.35;margin:.6em 0 0;}',
        '.har-year{font-size:.86em;line-height:1.35;color:#fff;opacity:1;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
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
        p.addEventListener('click', function () { openTitle(item, p, null, function () { refreshCard(); }); });
        c.appendChild(p);
        c.appendChild(el('div', 'har-title', item.name || 'Unknown'));
        c.appendChild(el('div', 'har-meta', (item.kind === 'show' ? 'Show' : 'Movie') + (item.year ? ' · ' + item.year : '')));
        var sb = null;
        if (item.sub) { sb = el('div', 'har-meta har-sub2', item.sub); sb.title = item.sub; c.appendChild(sb); }

        var btn = el('button', 'har-btn');
        btn.type = 'button';
        c.appendChild(btn);
        wantScores(item, function (sc) {
            var t = cardScoreText(sc);
            if (!t) return;
            var line = el('div', 'har-meta har-cscore', t);
            line.title = scoreTitle(sc);
            // The IMDb / Rotten Tomatoes line takes the place of the TMDB star line, never of a character name.
            if (sb && /^★/.test(item.sub || '')) c.replaceChild(line, sb);
            else c.insertBefore(line, btn);
        });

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
                btn.onclick = function () { openTitle(item, btn, null, refreshCard); };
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
        if (br && modalEl === br.ov) br = null;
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
            if (inBrowse()) browseBack(); else closeModal();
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
        var people = r.askedByPeople || [];
        if (people.length) {
            // Avatar(s), then "Asked 16 h ago by **Sonja**".
            var line = el('div', 'har-rq-who har-who-people');
            line.appendChild(avatarStack(people, 2.1));
            var txt = el('span', 'har-askedby-text', 'Asked ' + (r.askedAt ? ago(r.askedAt) + ' ' : '') + 'by ');
            peopleText(txt, people);
            line.appendChild(txt);
            b.appendChild(line);
        } else if (r.askedAt) b.appendChild(el('div', 'har-rq-who', 'Asked ' + ago(r.askedAt)));
        if (r.reason) b.appendChild(el('div', 'har-reason', 'Reason: ' + r.reason));
        main.appendChild(b);
        main.setAttribute('aria-label', (r.name || 'Unknown') + ', ' + st.text);
        main.onclick = function () {
            if (r.jellyfinId) { openInJellyfin(r.jellyfinId); return; }
            openTitle({ kind: r.kind, tmdbId: r.tmdbId, name: r.name, year: r.year, poster: r.poster, status: 'requested' },
                main, null, function () { loadView(view, true); });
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
            act('Turn down', '', function () {
                var why = window.prompt('Turn down ' + r.name + '?\n\nReason for ' + (r.askedBy || 'the person who asked') + ' (optional):', '');
                if (why === null) return Promise.reject({ quiet: true });
                why = why.trim().slice(0, 300);
                return request('POST', 'HolyArrsRequests/' + path + '/Decide?approve=false' + (why ? '&reason=' + encodeURIComponent(why) : ''))
                    .then(function () { toast('Turned down ' + r.name + '.'); });
            });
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
        if (d && (d.isAdmin || d.canSeeEveryone)) {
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
            d.downloads.forEach(function (x) {
                if (!d.isAdmin || !x.id) { g.appendChild(downloadCard(x)); return; }
                var box = el('div', 'har-dl-box');
                box.appendChild(downloadCard(x));
                box.appendChild(downloadActions(x, view));
                g.appendChild(box);
            });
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
        var people = requestPeople(d.requests);
        if (view.person && !people.some(function (p) { return personKey(p) === view.person; })) view.person = null;
        var reqs = !view.person ? d.requests : d.requests.filter(function (r) {
            return (r.askedByPeople || []).some(function (p) { return personKey(p) === view.person; });
        });
        var counts = { all: reqs.length, waiting: 0, progress: 0, ready: 0, declined: 0 };
        reqs.forEach(function (r) { counts[requestStatus(r).group]++; });
        if (people.length > 1) s2.appendChild(personChips(view, people));
        var chips = el('div', 'har-chips har-filter');
        FILTERS.forEach(function (f) {
            if (f[0] !== 'all' && !counts[f[0]]) return;
            var c = el('button', 'har-chip' + (view.filter === f[0] ? ' har-on' : ''), f[1] + ' ' + counts[f[0]]);
            c.type = 'button';
            c.onclick = function () { view.filter = f[0]; renderView(view); };
            chips.appendChild(c);
        });
        if (reqs.length) s2.appendChild(chips);
        var list = reqs.filter(function (r) { return view.filter === 'all' || requestStatus(r).group === view.filter; });
        if (!counts[view.filter] && view.filter !== 'all') { view.filter = 'all'; list = reqs; }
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
        var ws = watchSection(view);
        if (ws) root.appendChild(ws);
    }

    // "Everyone" plus one chip per person the server showed; filters the request grid to that person.
    function personChips(view, people) {
        var row = el('div', 'har-chips har-filter');
        [null].concat(people).forEach(function (p) {
            var k = p ? personKey(p) : null;
            var on = (view.person || null) === k;
            var c = el('button', 'har-chip har-chip-p' + (on ? ' har-on' : ''));
            c.type = 'button';
            c.setAttribute('aria-pressed', on ? 'true' : 'false');
            if (p) c.appendChild(personAvatar(p, 1.4));
            c.appendChild(document.createTextNode(!p ? 'Everyone' : personName(p) === 'you' ? 'You' : p.name));
            c.onclick = function () { view.person = k; renderView(view); };
            row.appendChild(c);
        });
        return row;
    }

    function watchSection(view) {
        if (!view.watch || !view.watch.length) return null;
        var sec = el('section', 'har-act-sec');
        sec.appendChild(el('h3', null, 'My watchlist (' + view.watch.length + ')'));
        sec.appendChild(el('p', 'har-note', 'Titles to request later. You get a notice when one comes out.'));
        var g = el('div', 'har-grid');
        view.watch.forEach(function (it) {
            var c = card(it);
            var x = el('button', 'har-link har-wl-x', 'Remove');
            x.type = 'button';
            x.setAttribute('aria-label', 'Remove ' + (it.name || '') + ' from your watchlist');
            x.onclick = function () {
                x.disabled = true;
                request('DELETE', 'HolyArrsRequests/Watchlist?kind=' + it.kind + '&tmdbId=' + encodeURIComponent(it.tmdbId)).then(function () {
                    view.watch = view.watch.filter(function (w) { return w !== it; });
                    state.homeAt = 0;
                    renderView(view);
                }).catch(function (err) { x.disabled = false; toast(err.message); });
            };
            c.appendChild(x);
            g.appendChild(c);
        });
        sec.appendChild(g);
        return sec;
    }

    function loadView(view, now) {
        if (view.loading) return;
        view.loading = true;
        view.lastLoad = Date.now();
        var problems = request('GET', 'HolyArrsRequests/Problems').catch(function () { return null; });
        var watch = request('GET', 'HolyArrsRequests/Watchlist').catch(function () { return null; });
        request('GET', 'HolyArrsRequests/Activity' + (view.scope ? '?scope=' + view.scope : '')).then(function (d) {
            return Promise.all([problems, watch]).then(function (pw) { view.problems = pw[0]; view.watch = pw[1] ? pw[1].items || [] : view.watch; return d; });
        }).then(function (d) {
            view.loading = false;
            view.error = null;
            view.data = d;
            view.scope = d.scope;
            if (d.scope === 'mine') view.person = null;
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
        var view = { root: root, scope: '', filter: 'all', person: null, data: null, lastLoad: 0, loading: false };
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
                row.insertBefore(rb, row.querySelector('.har-tools-btn'));
            }).catch(function () { state.reportFor = null; });
        }
        // Admins: search now, releases and seasons, on the title page's admin panel.
        if (info.isAdmin && it.tmdb && it.kind && (it.type === 'Movie' || it.type === 'Series') && !row.querySelector('.har-tools-btn')) {
            var tb = detailButton('har-tools-btn', 'tune', 'HolyArrs tools', function (b) {
                openTitle({ kind: it.kind, tmdbId: it.tmdb, name: it.name, year: it.year, poster: jellyfinPoster(id) }, b, { admin: true });
            });
            tb.setAttribute('data-for', id);
            row.appendChild(tb);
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
        var t = n.title ? String(n.title).split(':') : null;
        toast(n.text, n.jellyfinId ? function () { openInJellyfin(n.jellyfinId); }
            : t && t.length === 2 ? function () { openTitle({ kind: t[0], tmdbId: t[1] }, null); } : null, 6000);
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

    /* ---------- title, person, genre and streaming service pages ---------- */

    // One full-screen page with its own history: title -> actor -> title -> ... Back goes one step back.
    var br = null;

    function inBrowse() { return !!(br && modalEl === br.ov); }

    function openTitle(item, opener, opts, onChange) {
        browseGo({ type: 'title', kind: item.kind, tmdbId: String(item.tmdbId), item: item, admin: !!(opts && opts.admin), onChange: onChange }, opener);
    }
    function openPerson(id, name, opener) { browseGo({ type: 'person', id: String(id), name: name }, opener); }
    function openGenre(name, opener) { browseGo({ type: 'genre', name: name }, opener); }
    function openService(s, opener) { browseGo({ type: 'service', id: s.id, name: s.name, logo: s.logo }, opener); }
    function openBrowse(type, x, opener) { browseGo({ type: type, id: x.id, name: x.name, logo: x.logo }, opener); }

    function iconButton(icon, label, fn) {
        var b = el('button', 'har-ibtn');
        b.type = 'button';
        b.title = label;
        b.setAttribute('aria-label', label);
        var s = el('span', 'material-icons ' + icon);
        s.setAttribute('aria-hidden', 'true');
        b.appendChild(s);
        b.onclick = fn;
        return b;
    }

    function browseGo(entry, opener) {
        if (!inBrowse()) {
            closeModal(true);
            addStyle();
            modalOpener = opener || document.activeElement;
            var ov = el('div', 'har-br focuscontainer');
            ov.setAttribute('role', 'dialog');
            ov.setAttribute('aria-modal', 'true');
            var top = el('div', 'har-br-bar');
            var back = iconButton('arrow_back', 'Back', function () { browseBack(); });
            var crumb = el('div', 'har-br-crumb');
            var close = iconButton('close', 'Close', function () { closeModal(); });
            top.appendChild(back);
            top.appendChild(crumb);
            top.appendChild(close);
            var body = el('div', 'har-br-body');
            ov.appendChild(top);
            ov.appendChild(body);
            document.body.appendChild(ov);
            br = { ov: ov, body: body, back: back, crumb: crumb, stack: [], seq: 0, trailer: null };
            modalEl = ov;
            savedOverflow = document.documentElement.style.overflow;
            document.documentElement.style.overflow = 'hidden';
            window.addEventListener('keydown', onKey, true);
        } else if (br.stack.length) {
            br.stack[br.stack.length - 1].scroll = br.ov.scrollTop;
        }
        br.stack.push(entry);
        browseRender(false);
    }

    function browseBack() {
        if (!br) return;
        if (br.trailer) { closeTrailer(); return; }
        if (br.stack.length <= 1) { closeModal(); return; }
        br.stack.pop();
        browseRender(true);
    }

    function stale(my) { return !br || br.seq !== my; }

    function browseRender(restore) {
        var e = br.stack[br.stack.length - 1];
        var my = ++br.seq;
        closeTrailer();
        br.body.innerHTML = '';
        br.ov.scrollTop = 0;
        br.back.title = br.stack.length > 1 ? 'Back' : 'Close';
        br.back.setAttribute('aria-label', br.back.title);
        br.crumb.textContent = e.type === 'genre' ? e.name : e.type === 'service' ? e.name : (e.name || (e.item && e.item.name) || '');
        br.ov.setAttribute('aria-label', br.crumb.textContent || 'Details');
        focusEl(br.back);
        function done(focusTarget) {
            if (stale(my)) return;
            if (restore && e.scroll) br.ov.scrollTop = e.scroll;
            if (focusTarget) focusEl(focusTarget);
        }
        if (e.type === 'title') renderTitle(e, my, done);
        else if (e.type === 'person') renderPerson(e, my, done);
        else renderBrowseList(e, my, done);
    }

    function closeTrailer() {
        if (br && br.trailer) {
            var opener = br.trailer.opener;
            br.trailer.remove();
            br.trailer = null;
            if (opener && document.body.contains(opener)) focusEl(opener);
        }
    }

    function openTrailer(key, name, opener) {
        closeTrailer();
        var t = el('div', 'har-trailer');
        var f = el('iframe');
        f.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(key) + '?autoplay=1&rel=0&modestbranding=1';
        f.title = 'Trailer: ' + (name || '');
        f.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
        f.setAttribute('allowfullscreen', '');
        var x = el('button', 'har-close', '✕');
        x.type = 'button';
        x.setAttribute('aria-label', 'Close trailer');
        x.onclick = closeTrailer;
        t.appendChild(f);
        t.appendChild(x);
        t.addEventListener('click', function (ev) { if (ev.target === t) closeTrailer(); });
        t.opener = opener;
        br.ov.appendChild(t);
        br.trailer = t;
        focusEl(x);
    }

    // Scores from MDBList (IMDb, Rotten Tomatoes, Metacritic, Letterboxd, Trakt). The server saves them for a week;
    // here they're kept for the session and asked for in batches, one call for a whole page of cards.
    var scoreStore = {};
    var scoreQueue = [];
    var scoreTimer = null;
    var scoreWaits = 0;

    function wantScores(item, cb) {
        if (!item || !item.tmdbId || (item.kind !== 'movie' && item.kind !== 'show')) return;
        if (info && !info.scores) return;
        var key = item.kind + ':' + item.tmdbId;
        if (Object.prototype.hasOwnProperty.call(scoreStore, key)) {
            if (scoreStore[key]) cb(scoreStore[key]);
            return;
        }
        scoreQueue.push({ key: key, cb: cb });
        if (!scoreTimer) scoreTimer = setTimeout(flushScores, 80);
    }

    function flushScores() {
        scoreTimer = null;
        if (!info) {
            // Settings not loaded yet: wait a little, then give up quietly.
            if (++scoreWaits < 20) scoreTimer = setTimeout(flushScores, 300);
            else scoreQueue = [];
            return;
        }
        var q = scoreQueue;
        scoreQueue = [];
        if (!info.scores || !q.length) return;
        var keys = [];
        q.forEach(function (x) { if (keys.indexOf(x.key) < 0) keys.push(x.key); });
        for (var i = 0; i < keys.length; i += 60) {
            (function (part) {
                request('GET', 'HolyArrsRequests/Scores?items=' + encodeURIComponent(part.join(','))).then(function (r) {
                    var got = (r && r.scores) || {};
                    part.forEach(function (k) { scoreStore[k] = got[k] || null; });
                }).catch(function () { /* no scores this time */ }).then(function () {
                    q.forEach(function (x) {
                        if (part.indexOf(x.key) >= 0 && scoreStore[x.key]) {
                            try { x.cb(scoreStore[x.key]); } catch (e) { /* card gone */ }
                        }
                    });
                });
            })(keys.slice(i, i + 60));
        }
    }

    function cardScoreText(sc) {
        if (!sc) return '';
        var p = [];
        if (sc.imdb != null) p.push('IMDb ' + sc.imdb.toFixed(1));
        if (sc.rt != null) p.push((sc.rt >= 60 ? '🍅 ' : '🤢 ') + sc.rt + '%');
        if (!p.length && sc.metacritic != null) p.push('Metacritic ' + sc.metacritic);
        if (!p.length && sc.letterboxd != null) p.push('Letterboxd ' + sc.letterboxd.toFixed(1));
        return p.join(' · ');
    }

    function scoreTitle(sc) {
        var p = [];
        if (sc.imdb != null) p.push('IMDb ' + sc.imdb.toFixed(1) + '/10');
        if (sc.rt != null) p.push('Rotten Tomatoes critics ' + sc.rt + '%');
        if (sc.popcorn != null) p.push('audience ' + sc.popcorn + '%');
        if (sc.metacritic != null) p.push('Metacritic ' + sc.metacritic);
        if (sc.letterboxd != null) p.push('Letterboxd ' + sc.letterboxd.toFixed(1) + '/5');
        return p.join(', ');
    }

    function scoreBadges(d, sc) {
        var row = el('div', 'har-scores');
        var tv = isTv();
        var path = function (u) { return typeof u === 'string' && /^\/[^\s]*$/.test(u) ? u : null; };
        function add(cls, tag, value, suffix, title, href) {
            var b = el(href && !tv ? 'a' : 'span', 'har-score');
            if (href && !tv) { b.href = href; b.target = '_blank'; b.rel = 'noopener noreferrer'; }
            b.title = title;
            var t = el('span', 'har-ss ' + cls, tag);
            b.appendChild(t);
            b.appendChild(el('b', null, value));
            if (suffix) b.appendChild(el('i', null, suffix));
            row.appendChild(b);
            return t;
        }
        if (sc.imdb != null) add('har-ss-imdb', 'IMDb', sc.imdb.toFixed(1), '/10', 'IMDb' + (sc.imdbVotes ? ', ' + sc.imdbVotes.toLocaleString() + ' votes' : ''),
            sc.imdbId || d.imdbId ? 'https://www.imdb.com/title/' + encodeURIComponent(sc.imdbId || d.imdbId) + '/' : null);
        var rtLink = path(sc.rtUrl) ? 'https://www.rottentomatoes.com' + sc.rtUrl : null;
        if (sc.rt != null) add(sc.rt >= 60 ? 'har-ss-rt' : 'har-ss-rot', sc.rt >= 60 ? '🍅' : '🤢', sc.rt + '%', null, 'Rotten Tomatoes critics (Tomatometer)', rtLink);
        if (sc.popcorn != null) add('har-ss-rt', '🍿', sc.popcorn + '%', null, 'Rotten Tomatoes audience (Popcornmeter)', rtLink);
        if (sc.metacritic != null) {
            var mt = add('har-ss-mc', 'MC', String(sc.metacritic), null, 'Metacritic', path(sc.metacriticUrl) ? 'https://www.metacritic.com' + sc.metacriticUrl + '/' : null);
            mt.style.background = sc.metacritic >= 61 ? '#00ce7a' : sc.metacritic >= 40 ? '#ffbd3f' : '#ff6874';
            if (sc.metacritic >= 40 && sc.metacritic < 61) mt.style.color = '#000';
        }
        if (sc.letterboxd != null) add('har-ss-lb', 'LB', sc.letterboxd.toFixed(1), '/5', 'Letterboxd', path(sc.letterboxdUrl) ? 'https://letterboxd.com' + sc.letterboxdUrl : null);
        if (sc.trakt != null) add('har-ss-trakt', 'Trakt', sc.trakt + '%', null, 'Trakt', 'https://trakt.tv/search/tmdb/' + encodeURIComponent(d.tmdbId) + '?id_type=' + (d.kind === 'show' ? 'show' : 'movie'));
        if (d.score) add('har-ss-tmdb', 'TMDB', d.score.toFixed(1), '/10', 'TMDB' + (d.votes ? ', ' + d.votes.toLocaleString() + ' votes' : ''),
            'https://www.themoviedb.org/' + (d.kind === 'show' ? 'tv' : 'movie') + '/' + encodeURIComponent(d.tmdbId));
        return row.children.length > 1 ? row : null;
    }

    function linkButton(label, href) {
        var a = el('a', 'har-btn har-lbtn', label);
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        return a;
    }

    function actionButton(label, cls, fn) {
        var b = el('button', 'har-btn har-lbtn ' + (cls || ''), label);
        b.type = 'button';
        b.onclick = function () { fn(b); };
        return b;
    }

    function runtimeText(min) {
        if (!min) return null;
        var h = Math.floor(min / 60), m = min % 60;
        return (h ? h + 'h ' : '') + (m ? m + 'm' : '');
    }

    function personCard(p) {
        var c = el('div', 'har-pcard');
        var b = el('button', 'har-pphoto');
        b.type = 'button';
        b.setAttribute('aria-label', (p.name || '') + (p.character ? ', ' + p.character : ''));
        if (p.profile) { var img = el('img'); img.loading = 'lazy'; img.alt = ''; img.src = p.profile; b.appendChild(img); }
        else b.appendChild(el('span', 'har-pinit', (p.name || '?').split(' ').map(function (w) { return w.charAt(0); }).slice(0, 2).join('')));
        b.onclick = function () { openPerson(p.id, p.name, b); };
        c.appendChild(b);
        c.appendChild(el('div', 'har-title', p.name || ''));
        var sub = p.character || (p.department && p.department !== 'Acting' ? p.department : null) || (p.knownFor && p.knownFor.length ? p.knownFor.join(', ') : null);
        if (sub) c.appendChild(el('div', 'har-meta', sub));
        return c;
    }

    function personRow(sec, people) {
        var row = el('div', 'har-row focuscontainer-x');
        people.forEach(function (p) { if (p.id) row.appendChild(personCard(p)); });
        sec.appendChild(row);
    }

    function pageSection(title) {
        var s = el('div', 'har-sec har-psec');
        if (title) s.appendChild(el('h2', null, title));
        br.body.appendChild(s);
        return s;
    }

    function grid(items) {
        var g = el('div', 'har-grid');
        items.forEach(function (it) { g.appendChild(card(it)); });
        return g;
    }

    function renderTitle(e, my, done) {
        var it = e.item || { kind: e.kind, tmdbId: e.tmdbId };
        var hero = el('div', 'har-hero');
        var bg = el('div', 'har-hero-bg');
        hero.appendChild(bg);
        var inner = el('div', 'har-hero-in');
        hero.appendChild(inner);
        var pw = el('div', 'har-hero-poster');
        inner.appendChild(pw);
        var hb = el('div', 'har-hero-body');
        inner.appendChild(hb);
        var h = el('h1', 'har-h1', it.name || '');
        hb.appendChild(h);
        var facts = el('div', 'har-facts', (it.kind === 'show' ? 'Show' : 'Movie') + (it.year ? ' · ' + it.year : ''));
        hb.appendChild(facts);
        var loading = el('div', 'har-msg', 'Loading…');
        hb.appendChild(loading);
        br.body.appendChild(hero);
        function poster(src) {
            pw.innerHTML = '';
            if (!src) { pw.style.display = 'none'; return; }
            pw.style.display = '';
            var img = el('img'); img.alt = ''; img.src = src; pw.appendChild(img);
        }
        poster(it.poster);

        cached('title:' + it.kind + ':' + it.tmdbId, 300000, function () {
            return request('GET', 'HolyArrsRequests/Title?kind=' + it.kind + '&tmdbId=' + encodeURIComponent(it.tmdbId));
        }).then(function (d) {
            if (stale(my)) return;
            loading.remove();
            it.name = d.name || it.name;
            it.year = d.year || it.year;
            it.poster = d.poster || it.poster;
            it.overview = d.overview || it.overview;
            it.status = d.status;
            it.jellyfinId = d.jellyfinId;
            br.crumb.textContent = it.name || '';
            if (d.backdrop) bg.style.backgroundImage = 'url("' + d.backdrop.replace(/"/g, '%22') + '")';
            poster(it.poster);
            if (d.logo) {
                h.textContent = '';
                var lg = el('img', 'har-hero-logo');
                lg.alt = it.name || '';
                lg.src = d.logo;
                h.appendChild(lg);
            } else {
                h.textContent = it.name || '';
            }

            var f = [it.kind === 'show' ? 'Show' : 'Movie'];
            if (d.year) f.push(d.kind === 'show' && d.lastAired && d.state === 'Ended' && d.lastAired.slice(0, 4) !== String(d.year) ? d.year + '–' + d.lastAired.slice(0, 4) : String(d.year));
            if (d.seasons) f.push(d.seasons + (d.seasons === 1 ? ' season' : ' seasons'));
            if (runtimeText(d.runtime)) f.push(runtimeText(d.runtime));
            if (d.rating) f.push(d.rating);
            if (d.score) f.push('★ ' + d.score.toFixed(1));
            if (d.kind === 'show' && d.state) f.push(d.state);
            facts.textContent = f.join(' · ');
            wantScores(d, function (sc) {
                var row = scoreBadges(d, sc);
                if (!row || !facts.parentNode) return;
                facts.parentNode.insertBefore(row, facts.nextSibling);
                // The TMDB score moves into the badge row.
                facts.textContent = f.filter(function (x) { return !/^★ /.test(x); }).join(' · ');
            });

            if (d.genres && d.genres.length) {
                var gc = el('div', 'har-chips har-genres');
                d.genres.forEach(function (g) {
                    var c = chipButton(g, false, function () { openGenre(g, c); });
                    gc.appendChild(c);
                });
                hb.appendChild(gc);
            }
            if (d.tagline) hb.appendChild(el('p', 'har-tagline', d.tagline));
            if (d.overview) hb.appendChild(el('p', 'har-over', d.overview));
            var lead = (d.crew || []).filter(function (p) { return p.role === 'director' || p.role === 'creator'; });
            if (lead.length) {
                var by = el('div', 'har-by');
                by.appendChild(el('span', null, (lead[0].role === 'creator' ? 'Created by ' : 'Directed by ')));
                lead.slice(0, 3).forEach(function (p, i) {
                    if (i) by.appendChild(el('span', null, ', '));
                    var a = el('button', 'har-link', p.name);
                    a.type = 'button';
                    a.onclick = function () { openPerson(p.id, p.name, a); };
                    by.appendChild(a);
                });
                hb.appendChild(by);
            }
            var from = (d.kind === 'show' ? (d.networks || []).map(function (x) { return { type: 'network', x: x }; }) : [])
                .concat((d.companies || []).slice(0, d.kind === 'show' ? 2 : 3).map(function (x) { return { type: 'company', x: x }; }));
            if (from.length) {
                var fr = el('div', 'har-by har-from');
                fr.appendChild(el('span', null, d.kind === 'show' ? 'On ' : 'From '));
                from.forEach(function (f, i) {
                    if (i) fr.appendChild(el('span', null, ', '));
                    var a = el('button', 'har-link', f.x.name);
                    a.type = 'button';
                    a.title = 'More from ' + f.x.name;
                    a.onclick = function () { openBrowse(f.type, f.x, a); };
                    fr.appendChild(a);
                });
                hb.appendChild(fr);
            }
            if (d.outDate && !d.isOut && d.status !== 'available') {
                var od = new Date(d.outDate + 'T00:00:00');
                hb.appendChild(el('div', 'har-outdate', (d.kind === 'show' ? 'First episode ' : 'Out to watch at home ') + od.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })));
            }

            // Request (or play), with the same choices as the request window.
            var area = el('div', 'har-req');
            hb.appendChild(area);
            var item = { kind: d.kind, tmdbId: d.tmdbId, name: it.name, year: it.year, poster: it.poster, overview: it.overview, status: d.status, jellyfinId: d.jellyfinId };
            var changed = function () {
                it.status = item.status;
                delete cache['title:' + it.kind + ':' + it.tmdbId];
                if (e.onChange) e.onChange();
            };
            if (d.kind === 'show') showSeasons(item, area, el('div'), changed);
            else movieActions(item, area, changed);

            var links = el('div', 'har-links');
            if (d.status !== 'available') {
                var wl = actionButton('', '', function (b) {
                    b.disabled = true;
                    var on = d.onWatchlist;
                    (on ? request('DELETE', 'HolyArrsRequests/Watchlist?kind=' + d.kind + '&tmdbId=' + encodeURIComponent(d.tmdbId))
                        : request('POST', 'HolyArrsRequests/Watchlist', { kind: d.kind, tmdbId: d.tmdbId, name: it.name, poster: it.poster }))
                        .then(function () {
                            d.onWatchlist = !on;
                            state.homeAt = 0;
                            toast(on ? 'Removed from your watchlist.' : d.isOut || !d.outDate ? 'Added to your watchlist.' : 'Added to your watchlist. You\'ll get a notice when it\'s out.');
                            wlLabel();
                        })
                        .catch(function (err) { toast(err.message); })
                        .then(function () { b.disabled = false; });
                });
                var wlLabel = function () { wl.textContent = d.onWatchlist ? '✓ On my watchlist' : d.isOut || !d.outDate ? '+ Watchlist' : '+ Tell me when it\'s out'; };
                wlLabel();
                links.appendChild(wl);
            }
            if (d.trailer && d.trailer.key) {
                links.appendChild(actionButton('▶ Trailer', '', function (b) { openTrailer(d.trailer.key, it.name, b); }));
            }
            if (!isTv()) {
                if (d.imdbId) links.appendChild(linkButton('IMDb ↗', 'https://www.imdb.com/title/' + encodeURIComponent(d.imdbId) + '/'));
                links.appendChild(linkButton('TMDB ↗', 'https://www.themoviedb.org/' + (d.kind === 'show' ? 'tv' : 'movie') + '/' + encodeURIComponent(d.tmdbId)));
                if (info && info.holyArrsWebUrl) links.appendChild(linkButton('HolyArrs ↗', info.holyArrsWebUrl + '/title/' + d.kind + '/' + encodeURIComponent(d.tmdbId)));
            }
            if (links.children.length) hb.appendChild(links);

            if (d.streaming && d.streaming.length) {
                var ws = pageSection('Where to watch');
                var sv = el('div', 'har-svcs');
                d.streaming.forEach(function (s) {
                    var b = el('button', 'har-svc');
                    b.type = 'button';
                    b.title = 'More on ' + s.name;
                    b.setAttribute('aria-label', 'More on ' + s.name);
                    if (s.logo) { var im = el('img'); im.alt = ''; im.src = s.logo; b.appendChild(im); }
                    b.appendChild(el('span', null, s.name));
                    b.onclick = function () { openService(s, b); };
                    sv.appendChild(b);
                });
                ws.appendChild(sv);
            }
            if (d.cast && d.cast.length) personRow(pageSection('Cast'), d.cast);
            if (d.collection && d.collection.parts && d.collection.parts.length > 1) collectionSection(d.collection);
            if (d.keywords && d.keywords.length) {
                var kc = el('div', 'har-chips har-tags');
                d.keywords.forEach(function (k) {
                    var c = chipButton(k.name, false, function () { openBrowse('keyword', k, c); });
                    kc.appendChild(c);
                });
                pageSection('Themes').appendChild(kc);
            }
            if (d.titleId) adminPanel(pageSection(null), d, e.admin);
            if (d.similar && d.similar.length) fillRow(pageSection('More like this'), d.similar, null);
            cached('more:' + it.kind + ':' + it.tmdbId, 600000, function () {
                return request('GET', 'HolyArrsRequests/MoreFrom?kind=' + it.kind + '&tmdbId=' + encodeURIComponent(it.tmdbId));
            }).then(function (m) {
                if (stale(my) || !m.results || !m.results.length) return;
                fillRow(pageSection('More from ' + m.person + (m.role === 'creator' ? ' (creator)' : ' (director)')), m.results, null);
            }).catch(function () { /* optional row */ });
            done();
        }).catch(function (err) {
            if (stale(my)) return;
            loading.textContent = 'Could not load: ' + err.message;
            done();
        });
    }

    function renderPerson(e, my, done) {
        var head = el('div', 'har-person');
        var ph = el('div', 'har-person-photo');
        head.appendChild(ph);
        var hb = el('div', 'har-hero-body');
        head.appendChild(hb);
        hb.appendChild(el('h1', 'har-h1', e.name || ''));
        var loading = el('div', 'har-msg', 'Loading…');
        hb.appendChild(loading);
        br.body.appendChild(head);

        cached('person:' + e.id, 600000, function () {
            return request('GET', 'HolyArrsRequests/Person?tmdbId=' + encodeURIComponent(e.id));
        }).then(function (p) {
            if (stale(my)) return;
            loading.remove();
            e.name = p.name || e.name;
            br.crumb.textContent = e.name || '';
            hb.firstChild.textContent = e.name || '';
            if (p.profile) { var img = el('img'); img.alt = ''; img.src = p.profile; ph.appendChild(img); } else ph.style.display = 'none';
            var f = [];
            if (p.department) f.push(p.department === 'Acting' ? 'Actor' : p.department);
            if (p.birthday) {
                var born = new Date(p.birthday + 'T00:00:00');
                var end = p.deathday ? new Date(p.deathday + 'T00:00:00') : new Date();
                var age = end.getFullYear() - born.getFullYear() - ((end.getMonth() < born.getMonth() || (end.getMonth() === born.getMonth() && end.getDate() < born.getDate())) ? 1 : 0);
                f.push('Born ' + born.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) + (p.deathday ? '' : ' (' + age + ')'));
                if (p.deathday) f.push('Died ' + end.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) + ' (' + age + ')');
            }
            if (p.birthplace) f.push(p.birthplace);
            if (f.length) hb.appendChild(el('div', 'har-facts', f.join(' · ')));
            if (p.biography) {
                var bio = el('p', 'har-over har-bio', p.biography);
                hb.appendChild(bio);
                if (p.biography.length > 420) {
                    var more = el('button', 'har-link', 'Read more');
                    more.type = 'button';
                    more.onclick = function () { var open = bio.classList.toggle('har-open'); more.textContent = open ? 'Show less' : 'Read more'; };
                    hb.appendChild(more);
                }
            }
            var links = el('div', 'har-links');
            if (p.jellyfinId) links.appendChild(actionButton('Open in Jellyfin', '', function () { openInJellyfin(p.jellyfinId); }));
            if (!isTv()) {
                if (p.imdbId) links.appendChild(linkButton('IMDb ↗', 'https://www.imdb.com/name/' + encodeURIComponent(p.imdbId) + '/'));
                links.appendChild(linkButton('TMDB ↗', 'https://www.themoviedb.org/person/' + encodeURIComponent(p.id)));
            }
            if (links.children.length) hb.appendChild(links);

            // Everything they're in, filtered by kind; "not in my library" hides what's already here.
            var all = (p.movies || []).concat(p.shows || []).sort(function (a, b) { return (b.year || 9999) - (a.year || 9999); });
            var sec = pageSection('Movies and shows');
            var bar = el('div', 'har-chips har-filters');
            sec.appendChild(bar);
            var holder = el('div');
            sec.appendChild(holder);
            var st = e.filter || (e.filter = { kind: 'all', missing: false });
            function draw() {
                var list = all.filter(function (x) { return (st.kind === 'all' || x.kind === st.kind) && (!st.missing || x.status !== 'available'); });
                keepFocus(sec, function () {
                    bar.innerHTML = '';
                    [['all', 'All', all.length], ['movie', 'Movies', (p.movies || []).length], ['show', 'Shows', (p.shows || []).length]].forEach(function (k) {
                        bar.appendChild(chipButton(k[1] + ' (' + k[2] + ')', st.kind === k[0], function () { st.kind = k[0]; draw(); }));
                    });
                    var have = all.filter(function (x) { return x.status === 'available'; }).length;
                    bar.appendChild(chipButton('Not in my library', st.missing, function () { st.missing = !st.missing; draw(); }));
                    if (have) bar.appendChild(el('span', 'har-note har-have-count', have + ' in your library'));
                    holder.innerHTML = '';
                    if (!list.length) holder.appendChild(el('div', 'har-msg', 'Nothing here.'));
                    else holder.appendChild(grid(list));
                    if (p.showsNote && st.kind !== 'movie') holder.appendChild(el('div', 'har-note', p.showsNote));
                });
            }
            draw();
            done(bar.querySelector('.har-chip'));
        }).catch(function (err) {
            if (stale(my)) return;
            loading.textContent = 'Could not load: ' + err.message;
            done();
        });
    }

    // A movie series ("Dune Collection"): every part, and one button for the ones nobody asked for yet.
    function collectionSection(col) {
        var cs = pageSection(null);
        var head = el('div', 'har-col-head');
        head.appendChild(el('h2', null, col.name || 'Collection'));
        cs.appendChild(head);
        var have = col.parts.filter(function (p) { return p.status === 'available'; }).length;
        var sub = el('p', 'har-sub', have ? 'You have ' + have + ' of ' + col.parts.length + '.' : col.parts.length + ' movies.');
        cs.appendChild(sub);
        function draw() {
            var missing = col.parts.filter(function (p) { return p.status === 'none'; });
            var old = head.querySelector('.har-btn');
            if (old) old.remove();
            if (missing.length && !(info && info.canRequest === false)) {
                head.appendChild(actionButton('Request all missing (' + missing.length + ')', 'har-go', function (bt) { requestAll(missing, bt, function () { draw(); }); }));
            }
            fillRow(cs, col.parts, null);
        }
        draw();
    }

    function requestAll(items, btn, done) {
        if (!window.confirm('Request ' + items.length + (items.length === 1 ? ' movie' : ' movies') + '?\n\n' + items.map(function (i) { return nameYear(i.name, i.year); }).join('\n'))) return;
        btn.disabled = true;
        var sent = 0, held = 0, failed = null;
        var chain = Promise.resolve();
        items.forEach(function (it, i) {
            chain = chain.then(function () {
                if (failed) return null;
                btn.textContent = 'Requesting ' + (i + 1) + ' of ' + items.length + '…';
                return request('POST', 'HolyArrsRequests/Ask', { kind: 'movie', tmdbId: it.tmdbId, name: it.name, poster: it.poster })
                    .then(function (res) { it.status = 'requested'; if (res && res.held) held++; else sent++; }, function (e) { failed = e.message; });
            });
        });
        chain.then(function () {
            forgetCaches();
            var parts = [];
            if (sent) parts.push('Requested ' + sent + (sent === 1 ? ' movie' : ' movies'));
            if (held) parts.push((sent ? 'sent ' : 'Sent ') + held + ' to an admin for approval');
            var msg = parts.join(', ');
            toast(failed ? (msg ? msg + '. Then stopped: ' : 'Could not request: ') + failed : msg + '.');
            btn.disabled = false;
            if (done) done();
        });
    }

    var LANGS = [['', 'Any language'], ['en', 'English'], ['fr', 'French'], ['nl', 'Dutch'], ['de', 'German'], ['es', 'Spanish'], ['it', 'Italian'], ['pt', 'Portuguese'],
        ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese'], ['hi', 'Hindi'], ['da', 'Danish'], ['sv', 'Swedish'], ['no', 'Norwegian'], ['fi', 'Finnish'], ['pl', 'Polish'], ['tr', 'Turkish']];
    var DECADES = [['', 'Any year'], ['2020', '2020s'], ['2010', '2010s'], ['2000', '2000s'], ['1990', '1990s'], ['1980', '1980s'], ['1970', '1970s'], ['old', 'Before 1970']];
    var SORTS = [['popular', 'Popular'], ['rating', 'Top rated'], ['newest', 'Newest']];
    var SCORES = [['', 'Any score'], ['6', '★ 6+'], ['7', '★ 7+'], ['8', '★ 8+']];

    function selectBox(label, opts, value, fn) {
        var sel = el('select', 'har-sel');
        sel.setAttribute('aria-label', label);
        sel.title = label;
        opts.forEach(function (o) {
            var op = el('option', null, o[1]);
            op.value = o[0];
            if (o[0] === value) op.selected = true;
            sel.appendChild(op);
        });
        sel.onchange = function () { fn(sel.value); };
        return sel;
    }

    function browseQuery(e) {
        var q = [];
        if (e.type === 'genre') q.push('genre=' + encodeURIComponent(e.name));
        else if (e.type === 'service') q.push('services=' + encodeURIComponent(e.id));
        else q.push(e.type + '=' + encodeURIComponent(e.id));
        var f = e.f;
        q.push('sort=' + f.sort);
        if (f.lang) q.push('language=' + f.lang);
        if (f.decade === 'old') q.push('yearTo=1969');
        else if (f.decade) q.push('yearFrom=' + f.decade + '&yearTo=' + (+f.decade + 9));
        if (f.score) q.push('minScore=' + f.score);
        return q.join('&');
    }

    function browseSub(e) {
        var n = e.name || '';
        if (e.type === 'genre') return 'Popular ' + n.toLowerCase() + ' titles to request.';
        if (e.type === 'service') return 'Popular on ' + n + ' right now.';
        if (e.type === 'network') return 'Shows from ' + n + '.';
        if (e.type === 'keyword') return 'Movies and shows about \u201c' + n + '\u201d.';
        return 'Movies and shows from ' + n + '.';
    }

    // A genre, streaming service, studio, network or theme: movies and shows in a grid, with filters.
    function renderBrowseList(e, my, done) {
        var head = el('div', 'har-blist-head');
        var lg = el('img', 'har-blist-logo');
        lg.alt = '';
        if (e.logo) lg.src = e.logo; else lg.style.display = 'none';
        head.appendChild(lg);
        var h1 = el('h1', 'har-h1', e.name || '');
        head.appendChild(h1);
        var sub = el('p', 'har-sub', browseSub(e));
        head.appendChild(sub);
        br.body.appendChild(head);
        if (e.type === 'company' || e.type === 'network' || e.type === 'keyword') {
            cached('bn:' + e.type + ':' + e.id, 3600000, function () { return request('GET', 'HolyArrsRequests/BrowseName?type=' + e.type + '&id=' + e.id); })
                .then(function (n) {
                    if (stale(my)) return;
                    if (n.name && !e.name) { e.name = n.name; h1.textContent = n.name; br.crumb.textContent = n.name; sub.textContent = browseSub(e); }
                    if (n.logo && !e.logo) { e.logo = n.logo; lg.src = n.logo; lg.style.display = ''; }
                }).catch(function () { /* heading only */ });
        }
        var sec = pageSection(null);
        var bar = el('div', 'har-chips har-filters');
        sec.appendChild(bar);
        var holder = el('div');
        sec.appendChild(holder);
        var kinds = e.type === 'network' ? ['show'] : ['movie', 'show'];
        var f = e.f || (e.f = { kind: e.type === 'network' ? 'show' : null, sort: 'popular', lang: '', decade: '', score: '' });
        var lists = e.lists || (e.lists = {});
        var first = true;
        function key(kind) { return kind + '|' + browseQuery(e); }
        function fetchPage(kind, page) {
            return cached('b:' + key(kind) + '&p=' + page, 600000, function () {
                return request('GET', 'HolyArrsRequests/Browse?kind=' + kind + '&' + browseQuery(e) + '&page=' + page);
            });
        }
        function ensure(kind) {
            var k = key(kind);
            if (lists[k]) return Promise.resolve(lists[k]);
            return fetchPage(kind, 1).then(function (d) {
                return (lists[k] = { items: d.results || [], page: 1, total: d.totalPages || 1, limited: !!d.limited });
            }, function () { return (lists[k] = { items: [], page: 1, total: 1, error: true }); });
        }
        function draw() {
            var sel = document.activeElement && document.activeElement.tagName === 'SELECT' && sec.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : null;
            holder.innerHTML = '';
            holder.appendChild(el('div', 'har-msg', 'Loading…'));
            Promise.all(kinds.map(ensure)).then(function (r) {
                if (stale(my)) return;
                var got = {};
                kinds.forEach(function (k, i) { got[k] = r[i]; });
                if (!f.kind) f.kind = got.movie.items.length || !got.show.items.length ? 'movie' : 'show';
                var L = got[f.kind];
                keepFocus(sec, function () {
                    bar.innerHTML = '';
                    if (kinds.length > 1) {
                        [['movie', 'Movies'], ['show', 'Shows']].forEach(function (k) {
                            bar.appendChild(chipButton(k[1], f.kind === k[0], function () { f.kind = k[0]; draw(); }));
                        });
                        bar.lastChild.classList.add('har-chip-gap');
                    }
                    if (!L.limited) {
                        SORTS.forEach(function (o) { bar.appendChild(chipButton(o[1], f.sort === o[0], function () { f.sort = o[0]; draw(); })); });
                        bar.appendChild(selectBox('Original language', LANGS, f.lang, function (v) { f.lang = v; draw(); }));
                        bar.appendChild(selectBox('Years', DECADES, f.decade, function (v) { f.decade = v; draw(); }));
                        bar.appendChild(selectBox('Score', SCORES, f.score, function (v) { f.score = v; draw(); }));
                    }
                    holder.innerHTML = '';
                    if (!L.items.length) {
                        holder.appendChild(el('div', 'har-msg', L.error ? 'Could not load this list.' : 'Nothing found. Try other filters.'));
                        return;
                    }
                    var g = grid(L.items);
                    holder.appendChild(g);
                    if (L.page < L.total) {
                        var more = actionButton('Show more', 'har-more', function () {
                            more.disabled = true;
                            more.textContent = 'Loading…';
                            fetchPage(f.kind, L.page + 1).then(function (d) {
                                if (stale(my)) return;
                                L.page++;
                                var seen = {};
                                L.items.forEach(function (x) { seen[x.kind + x.tmdbId] = 1; });
                                var add = (d.results || []).filter(function (x) { return !seen[x.kind + x.tmdbId]; });
                                L.items = L.items.concat(add);
                                add.forEach(function (x) { g.appendChild(card(x)); });
                                if (L.page >= L.total || !add.length) more.remove();
                                else { more.disabled = false; more.textContent = 'Show more'; }
                            }).catch(function (err) { more.disabled = false; more.textContent = 'Show more'; toast(err.message); });
                        });
                        holder.appendChild(more);
                    }
                    if (L.limited) holder.appendChild(el('div', 'har-note', 'Filters need Jellyfin\'s TMDB connection, which didn\'t answer.'));
                });
                if (sel) {
                    var again = [].filter.call(bar.querySelectorAll('select'), function (x) { return x.getAttribute('aria-label') === sel; })[0];
                    if (again) focusEl(again);
                }
                if (first) { first = false; done(bar.querySelector('.har-chip')); }
            });
        }
        draw();
    }

    /* ---------- admin tools: search now, releases, seasons ---------- */

    function adminPanel(sec, d, startOpen) {
        var box = el('details', 'har-adv har-admin');
        box.appendChild(el('summary', null, 'HolyArrs tools (admins)'));
        var body = el('div', 'har-admin-body');
        box.appendChild(body);
        sec.appendChild(box);
        var loaded = false;
        function load() {
            loaded = true;
            body.innerHTML = '';
            body.appendChild(el('div', 'har-msg', 'Loading…'));
            request('GET', 'HolyArrsRequests/Admin/Title?kind=' + d.kind + '&tmdbId=' + encodeURIComponent(d.tmdbId)).then(function (a) {
                body.innerHTML = '';
                if (!a.titleId) { body.appendChild(el('div', 'har-msg', 'HolyArrs doesn\'t keep this title yet.')); return; }
                (a.slots || []).forEach(function (s) {
                    body.appendChild(el('div', 'har-aline', (a.slots.length > 1 ? s.version + ': ' : '') + (s.label || s.state) + (s.reason ? ' · ' + s.reason : '')));
                });
                var where = [a.folder, a.rules ? 'Quality profile: ' + a.rules : null].filter(Boolean).join(' · ');
                if (where) body.appendChild(el('div', 'har-note', where));
                if (a.gate) body.appendChild(el('div', 'har-note', a.gate));
                if (a.outcome) body.appendChild(el('div', 'har-aline har-warn', a.outcome));
                var acts = el('div', 'har-links');
                acts.appendChild(actionButton('Search now', 'har-go', function (b) {
                    b.disabled = true;
                    request('POST', 'HolyArrsRequests/Admin/Title/' + a.titleId + '/Search').then(function () {
                        toast('Searching for ' + (a.name || d.name) + '…');
                        setTimeout(function () { if (document.body.contains(body)) load(); }, 9000);
                    }).catch(function (x) { b.disabled = false; toast(x.message); });
                }));
                acts.appendChild(actionButton('Refresh', '', function () { load(); }));
                body.appendChild(acts);

                if (a.seasons && a.seasons.length) {
                    body.appendChild(el('div', 'har-flabel', 'Keep seasons up to date'));
                    var list = el('div', 'har-seasons');
                    a.seasons.forEach(function (s) {
                        var row = el('label', 'har-season');
                        var cb = el('input');
                        cb.type = 'checkbox';
                        cb.checked = !!s.keep;
                        row.appendChild(cb);
                        row.appendChild(el('span', 'har-sname', s.name || seasonName(s.number)));
                        row.appendChild(el('span', 'har-scount', (s.inLibrary || 0) + ' of ' + (s.aired || s.episodes || 0) + ' here' + (s.downloading ? ' · ' + s.downloading + ' downloading' : '')));
                        cb.onchange = function () {
                            cb.disabled = true;
                            request('POST', 'HolyArrsRequests/Admin/Title/' + a.titleId + '/Season/' + s.number + '?keep=' + cb.checked).then(function () {
                                cb.disabled = false;
                                toast((cb.checked ? 'Keeping ' : 'Stopped keeping ') + (s.name || seasonName(s.number)) + ' up to date.');
                            }).catch(function (x) { cb.disabled = false; cb.checked = !cb.checked; toast(x.message); });
                        };
                        list.appendChild(row);
                    });
                    body.appendChild(list);
                }

                body.appendChild(el('div', 'har-flabel', 'Releases found' + (a.releasesTotal ? ' (' + a.releasesTotal + ')' : '')));
                if (!a.releases || !a.releases.length) {
                    body.appendChild(el('div', 'har-msg', 'No releases from the last search.'));
                    return;
                }
                var rl = el('div', 'har-rels');
                a.releases.forEach(function (r) {
                    var c = el('div', 'har-rel');
                    var top = el('div', 'har-rel-top');
                    var cls = r.state === 'chosen' ? 'har-st-ok' : r.passed ? 'har-st-busy' : 'har-st-bad';
                    var word = r.state === 'chosen' ? 'Chosen' : r.passed ? (r.rank ? '#' + r.rank : 'Passed') : 'Refused';
                    top.appendChild(el('span', 'har-pill ' + cls, word));
                    top.appendChild(el('span', 'har-rel-name', r.name));
                    c.appendChild(top);
                    var meta = [fmtSize(r.size), r.source, r.protocol, r.step ? r.step.replace(/_/g, ' ') : null, r.points != null ? r.points + ' points' : null, r.publishedAt ? ago(r.publishedAt) : null].filter(Boolean);
                    c.appendChild(el('div', 'har-note', meta.join(' · ')));
                    if (r.reasons && r.reasons.length) c.appendChild(el('div', 'har-rel-why', r.reasons.join(' · ')));
                    if (r.state !== 'chosen') {
                        var pick = actionButton(r.passed && !r.needsForce ? 'Download this' : 'Download anyway', '', function (b) {
                            var force = !r.passed || r.needsForce;
                            if (force && !window.confirm('HolyArrs refused this release' + (r.reasons && r.reasons.length ? ': ' + r.reasons[0] : '') + '. Download it anyway?')) return;
                            b.disabled = true;
                            request('POST', 'HolyArrsRequests/Admin/Release/' + r.id + '/Choose?force=' + force).then(function (res) {
                                toast('Sent to the downloader.' + (res && res.warning ? ' ' + res.warning : ''));
                                load();
                            }).catch(function (x) { b.disabled = false; toast(x.message); });
                        });
                        c.appendChild(pick);
                    }
                    rl.appendChild(c);
                });
                body.appendChild(rl);
            }).catch(function (x) {
                body.innerHTML = '';
                body.appendChild(el('div', 'har-msg', 'Could not load: ' + x.message));
            });
        }
        box.addEventListener('toggle', function () { if (box.open && !loaded) load(); });
        if (startOpen) {
            box.open = true;
            if (!loaded) load();
            setTimeout(function () { try { box.scrollIntoView({ block: 'start' }); } catch (x) { /* old browsers */ } focusEl(box.querySelector('summary')); }, 50);
        }
    }

    function downloadActions(d, view) {
        var acts = el('div', 'har-rq-acts har-dl-acts');
        function act(label, action, confirmText) {
            var b = el('button', 'har-btn', label);
            b.type = 'button';
            b.onclick = function () {
                if (confirmText && !window.confirm(confirmText)) return;
                b.disabled = true;
                request('POST', 'HolyArrsRequests/Admin/Download/' + d.id + '/' + action).then(function () {
                    toast(label + ': ' + (d.title || 'download') + '.');
                    loadView(view, true);
                }).catch(function (x) { b.disabled = false; toast(x.message); });
            };
            acts.appendChild(b);
        }
        if (d.phase === 'paused') act('Resume', 'resume');
        else act('Pause', 'pause');
        act('Find another', 'replace', 'Remove this download and look for a different release of ' + (d.title || 'this title') + '?');
        act('Remove', 'remove', 'Remove this download and its partial files? HolyArrs won\'t look for another release.');
        return acts;
    }

    /* ---------- people on Jellyfin's own person pages ---------- */

    var PERSON_ID = 'holyarrs-person-section';

    function placePersonRows(page, id, it) {
        var host = page.querySelector('.detailPageContent') || page;
        var existing = host.querySelector('#' + PERSON_ID);
        if (existing && existing.dataset.key === id) return;
        if (state.personFor === id) return;
        if (existing) existing.remove();
        state.personFor = id;
        cached('person:' + it.tmdb, 600000, function () {
            return request('GET', 'HolyArrsRequests/Person?tmdbId=' + encodeURIComponent(it.tmdb));
        }).then(function (p) {
            if (detailsId() !== id || host.querySelector('#' + PERSON_ID)) return;
            var wrap = el('div');
            wrap.id = PERSON_ID;
            wrap.dataset.key = id;
            var movies = (p.movies || []).filter(function (x) { return x.status !== 'available'; });
            var shows = (p.shows || []).filter(function (x) { return x.status !== 'available'; });
            if (!movies.length && !shows.length) return;
            var s1 = rowSection(null, 'Request from HolyArrs', 'Movies and shows with ' + (p.name || it.name) + ' that aren\'t in your library. ' + tapWord() + ' a poster for details.');
            var all = el('button', 'har-link', 'See everything with ' + (p.name || it.name) + ' →');
            all.type = 'button';
            all.onclick = function () { openPerson(it.tmdb, p.name || it.name, all); };
            s1.appendChild(all);
            wrap.appendChild(s1);
            if (movies.length) { var m = rowSection(null, 'Movies'); fillRow(m, movies.slice(0, 30), null); wrap.appendChild(m); }
            if (shows.length) { var s = rowSection(null, 'Shows'); fillRow(s, shows.slice(0, 30), null); wrap.appendChild(s); }
            host.appendChild(wrap);
        }).catch(function () { /* quiet on details pages */ });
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
                if (item.Type === 'Person') return { type: 'Person', tmdb: (item.ProviderIds || {}).Tmdb, name: item.Name };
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

    // A round Jellyfin profile picture; the person's initials in a filled circle when there is none.
    function personAvatar(person, size) {
        var name = (person && person.name) || '';
        var box = el('span', 'har-av');
        box.style.width = box.style.height = size + 'em';
        box.setAttribute('aria-hidden', 'true');
        function initials() {
            box.textContent = '';
            var parts = name.split(/[\s._-]+/).filter(Boolean);
            var i = el('span', 'har-av-i', (parts.length > 1 ? parts[0].charAt(0) + parts[1].charAt(0) : (parts[0] || '?').charAt(0)).toUpperCase());
            i.style.fontSize = (size * 0.42) + 'em';
            box.appendChild(i);
        }
        if (person && person.id) {
            var img = el('img');
            img.alt = '';
            img.onerror = initials;
            img.src = api().getUrl('Users/' + person.id + '/Images/Primary', { maxHeight: 90, quality: 90 });
            box.appendChild(img);
        } else {
            initials();
        }
        return box;
    }

    // Up to three overlapping avatars.
    function avatarStack(people, size) {
        var s = el('span', 'har-avs');
        people.slice(0, 3).forEach(function (p) { s.appendChild(personAvatar(p, size)); });
        return s;
    }

    // "**you**", "**Sonja**" or "**Sonja** and 2 others" (the server puts the viewer first).
    function personName(p) {
        var me = String(api().getCurrentUserId() || '').replace(/-/g, '').toLowerCase();
        return p.mine || (p.id && p.id.toLowerCase() === me) ? 'you' : p.name;
    }

    // One key per person: the Jellyfin user id, else the name.
    function personKey(p) {
        return p.id ? String(p.id).toLowerCase() : 'n:' + String(p.name || '').toLowerCase();
    }

    // Everyone who asked for one of these requests, the busiest first.
    function requestPeople(requests) {
        var seen = {};
        var list = [];
        requests.forEach(function (r) {
            (r.askedByPeople || []).forEach(function (p) {
                var k = personKey(p);
                if (!seen[k]) list.push(seen[k] = { p: p, n: 0 });
                seen[k].n++;
            });
        });
        return list.sort(function (a, b) { return b.n - a.n; }).map(function (x) { return x.p; });
    }

    function peopleText(node, people) {
        node.appendChild(el('b', null, personName(people[0])));
        var n = people.length - 1;
        if (n > 0) node.appendChild(document.createTextNode(' and ' + n + (n === 1 ? ' other' : ' others')));
    }

    // "Requested by sonja and 1 other · 15 h ago" (also the cache key for the details row).
    function askedLine(r) {
        if (!r || !r.asked || !r.people || !r.people.length) return '';
        var n = r.people.length - 1;
        var when = ago(r.askedAt);
        return 'Requested by ' + personName(r.people[0]) + (n > 0 ? ' and ' + n + (n === 1 ? ' other' : ' others') : '') + (when ? ' · ' + when : '');
    }

    // A pill with avatar(s) and "Requested by **sonja** · 15 h ago" right under the buttons, visible without opening More details.
    function placeAsked(page, r) {
        var text = askedLine(r);
        var row = page.querySelector('.mainDetailButtons');
        var box = page.querySelector('.har-askedby');
        if (!text) {
            if (box) box.remove();
            return;
        }

        if (!box) {
            box = el('div', 'har-askedby');
        }

        if (box.getAttribute('data-k') !== text) {
            box.setAttribute('data-k', text);
            box.textContent = '';
            var pill = el('span', 'har-askedby-pill');
            pill.appendChild(avatarStack(r.people, 1.9));
            var t = el('span', 'har-askedby-text', 'Requested by ');
            peopleText(t, r.people);
            var when = ago(r.askedAt);
            if (when) t.appendChild(el('span', 'har-askedby-when', ' · ' + when));
            pill.appendChild(t);
            box.appendChild(pill);
        }

        // Follow the buttons' alignment when a theme centres them.
        try { box.style.textAlign = /center/.test(window.getComputedStyle(row).justifyContent) ? 'center' : ''; } catch (x) { /* keep left */ }
        if (row && row.parentNode && box.previousSibling !== row) row.parentNode.insertBefore(box, row.nextSibling);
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
            if (!it || !it.kind) return [it, null];
            return cached('asked:' + id + ':' + api().getCurrentUserId(), 60000, function () {
                return request('GET', 'HolyArrsRequests/ItemRequest?itemId=' + id);
            }).then(function (r) { return [it, r]; }, function () { return [it, null]; });
        }).then(function (res) {
            var it = res[0];
            if (detailsId() !== id) return;
            if (it && it.type === 'Person') { if (it.tmdb) placePersonRows(page, id, it); return; }
            placeDetailButtons(page, id, it);
            var asked = askedLine(res[1]);
            placeAsked(page, res[1]);
            var link = it && it.tmdb && it.kind && info.holyArrsWebUrl ? info.holyArrsWebUrl + '/title/' + it.kind + '/' + encodeURIComponent(it.tmdb) : null;
            var p = it && info.posterProgress ? prog.map[(it.progressId || '').replace(/-/g, '')] : null;
            var key = id + '|' + (link || '') + '|' + (p ? progText(p) + pct(p.progress) : '') + '|' + asked;
            var box = page.querySelector('.har-dmeta');
            if (box && box.getAttribute('data-k') === key) return;
            if (!link && !p && !asked) { if (box) box.remove(); return; }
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
            cached('pp:' + query.toLowerCase(), 300000, function () {
                return request('GET', 'HolyArrsRequests/People?query=' + encodeURIComponent(query));
            }).then(function (d) {
                if (my !== state.seq || !d.people || !d.people.length) return;
                var ps = rowSection(null, 'People', tapWord() + ' someone to see all their movies and shows.');
                var row = el('div', 'har-row focuscontainer-x');
                d.people.forEach(function (p) { row.appendChild(personCard(p)); });
                ps.appendChild(row);
                root.appendChild(ps);
            }).catch(function () { /* optional row */ });
            return;
        }
        var rows = [
            ['Trending now', 'row=trending'],
            ['Popular movies', 'row=popular&kind=movie'],
            ['Popular shows', 'row=popular&kind=show'],
            ['Coming soon', 'row=upcoming&kind=movie']
        ];
        var genres = rowSection(null, 'Browse by genre');
        cached('genres', 3600000, function () { return request('GET', 'HolyArrsRequests/Genres'); }).then(function (d) {
            if (my !== state.seq || !d.genres || !d.genres.length) { genres.remove(); return; }
            var gc = el('div', 'har-chips');
            d.genres.forEach(function (g) { var c = chipButton(g.name, false, function () { openGenre(g.name, c); }); gc.appendChild(c); });
            genres.appendChild(gc);
        }).catch(function () { genres.remove(); });
        rows.forEach(function (r, i) {
            if (i === 1) root.appendChild(genres);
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

    /* ---------- Home page: "Coming to your library" and "Your watchlist" ---------- */

    var HOME_ID = 'holyarrs-home-rows';

    function homeRequestCard(q, plain) {
        var st = requestStatus(q);
        var c = el('div', 'har-card har-home-card' + (plain ? ' har-plain' : ''));
        var p = el('button', 'har-poster');
        p.type = 'button';
        p.title = q.name || '';
        p.setAttribute('aria-label', (q.name || 'Unknown') + ', ' + st.text);
        if (q.poster) { var img = el('img'); img.loading = 'lazy'; img.alt = ''; img.src = q.poster; p.appendChild(img); }
        else p.appendChild(el('div', 'har-noimg', q.name || ''));
        // Titles that are already in the library open in Jellyfin itself.
        p.onclick = plain && q.jellyfinId ? function () { openInJellyfin(q.jellyfinId); }
            : function () { openTitle({ kind: q.kind, tmdbId: q.tmdbId, name: q.name, year: q.year, poster: q.poster, status: 'requested' }, p); };
        c.appendChild(p);
        c.appendChild(el('div', 'har-title', q.name || 'Unknown'));
        // The "Requested by …" rows only list titles that are already on the server, so they carry no status pill.
        if (plain) {
            if (q.year) c.appendChild(el('div', 'har-year', String(q.year)));
            return c;
        }
        c.appendChild(el('span', 'har-pill ' + st.cls, st.text));
        if (q.download && q.download.phase === 'downloading') c.appendChild(bar(q.download.progress));
        return c;
    }

    function homeRow(items, plain) {
        var row = el('div', 'har-row focuscontainer-x');
        items.forEach(function (q) { row.appendChild(homeRequestCard(q, plain)); });
        return row;
    }

    function askedTime(q) { return Date.parse(q.askedAt) || 0; }

    // Requests grouped by the first person who asked (null: nobody known), newest first in each group;
    // the busiest people first, then the most recent, the unknown group last.
    function byRequester(requests) {
        var groups = {};
        var list = [];
        requests.forEach(function (q) {
            var p = (q.askedByPeople || [])[0] || null;
            var k = p ? personKey(p) : '';
            if (!groups[k]) list.push(groups[k] = { key: k, person: p, items: [] });
            groups[k].items.push(q);
        });
        list.forEach(function (g) { g.items.sort(function (a, b) { return askedTime(b) - askedTime(a); }); });
        return list.sort(function (a, b) {
            return (!a.person - !b.person) || (b.items.length - a.items.length) || (askedTime(b.items[0]) - askedTime(a.items[0]));
        });
    }

    // "(avatar) Requested by **Sonja**" and, when cut off, "20 of 34" on the right.
    function personHomeRow(g) {
        var sec = el('div', 'har-sec');
        var h = el('h2', 'har-person-h');
        if (g.person) {
            h.appendChild(personAvatar(g.person, 1.5));
            var t = el('span', null, 'Requested by ');
            t.appendChild(el('b', null, personName(g.person)));
            h.appendChild(t);
        } else h.appendChild(el('span', null, 'Requested'));
        if (g.items.length > 20) h.appendChild(el('span', 'har-person-n', '20 of ' + g.items.length));
        sec.appendChild(h);
        sec.appendChild(homeRow(g.items.slice(0, 20), true));
        return sec;
    }

    function tickHome() {
        if (!info || info.homeRows === false || state.homeLoading) return;
        var page = visible(document.querySelectorAll('#indexPage'));
        var host = page && visible(page.querySelectorAll('.homeSectionsContainer'));
        if (!host) return;
        var have = host.querySelector('#' + HOME_ID);
        var busy = have && have.dataset.busy === '1';
        if (have && Date.now() - (state.homeAt || 0) < (busy ? 15000 : 60000)) return;
        state.homeLoading = true;
        state.homeAt = Date.now();
        Promise.all([
            request('GET', 'HolyArrsRequests/Activity').catch(function () { return null; }),
            request('GET', 'HolyArrsRequests/Watchlist').catch(function () { return null; })
        ]).then(function (r) {
            state.homeLoading = false;
            var pg = visible(document.querySelectorAll('#indexPage'));
            var h = pg && visible(pg.querySelectorAll('.homeSectionsContainer'));
            if (!h || !r[0]) return;
            // The server decides whose requests this user may see; turned-down ones stay off the home page.
            var all = (r[0].requests || []).filter(function (q) { return q.state !== 'turned_down'; });
            // Only titles that are really on the server, split per person.
            var here = all.filter(function (q) { return q.state === 'available' && q.jellyfinId; });
            var groups = byRequester(here).slice(0, 5);
            var coming = all.filter(function (q) {
                return q.state !== 'available' && (q.askedByPeople || []).some(function (p) { return p.mine; });
            }).slice(0, 20);
            var watch = ((r[1] && r[1].items) || []).filter(function (w) { return w.status !== 'available'; });
            function qk(q) { return q.kind + q.tmdbId + requestStatus(q).text; }
            var key = JSON.stringify([groups.map(function (g) { return [g.key, g.items.length, g.items.slice(0, 20).map(qk)]; }),
                coming.map(qk), watch.map(function (w) { return w.kind + w.tmdbId + w.status + w.sub; })]);
            var old = h.querySelector('#' + HOME_ID);
            if (old && old.dataset.key === key) return;
            var nb = el('div');
            nb.id = HOME_ID;
            nb.dataset.key = key;
            nb.dataset.busy = all.some(function (q) { return q.download; }) ? '1' : '0';
            groups.forEach(function (g) { nb.appendChild(personHomeRow(g)); });
            if (coming.length) {
                var s1 = rowSection(null, 'Coming to your library', null);
                s1.appendChild(homeRow(coming));
                nb.appendChild(s1);
            }
            if (watch.length) {
                var s2 = rowSection(null, 'Your watchlist', null);
                fillRow(s2, watch, null);
                nb.appendChild(s2);
            }
            if (old) old.replaceWith(nb);
            else {
                // Below the Recently Added rows when the home screen has them, otherwise right under the first row.
                var anchor = null;
                var kids = Array.prototype.slice.call(h.children);
                for (var i = kids.length - 1; i >= 0; i--) {
                    var hd = kids[i].querySelector && kids[i].querySelector('h2, h1, .sectionTitle');
                    if (hd && /^recently added/i.test((hd.textContent || '').trim()) && kids[i].getBoundingClientRect().height > 0) { anchor = kids[i]; break; }
                }
                if (anchor && anchor.parentNode === h) h.insertBefore(nb, anchor.nextSibling);
                else h.insertBefore(nb, h.children[1] || null);
            }
        }).catch(function () { state.homeLoading = false; });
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
        if (/^#\/home/i.test(hash) || hash === '' || hash === '#/') tickHome();
    }

    setInterval(tick, 400);
    setInterval(function () { if (api() && api().accessToken && api().accessToken()) { tickViews(); tickProgress(); tickNotices(); } }, 1000);
    window.addEventListener('hashchange', function () { closeModal(true); state.personFor = null; tick(); });
})();
