// Look of the Piano Tiles first screen. Only styling: the game's own buttons are restyled, none are replaced.
export default String.raw`(function () {
  if (window.__skin) return;
  var q = function (s) { return document.querySelector(s); };
  var all = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  var H = '#screen-home ';
  var css = [
    '{background:var(--app-bg);padding:0}',
    '.home-header{position:relative;flex:none;padding:max(16px,calc(var(--safe-top) - 4px)) 20px 12px}',
    '.brand h1{position:absolute;left:0;right:0;text-align:center;pointer-events:none;font-size:15px;font-weight:500;letter-spacing:.3em;text-transform:uppercase;color:var(--app-muted)}',
    '#btn-host-close,#btn-open-calibrate{position:relative;background:none;border:1.5px solid var(--app-track)}',
    '#btn-host-close{width:44px;height:44px;border-radius:50%;justify-content:center;padding:0}',
    '#btn-open-calibrate{border-radius:6px;color:var(--app-muted)}',
    '.home-content{flex:1;min-height:0;gap:12px;padding:4px 20px 16px}',
    '.sk-hero{order:1;flex:1 0 140px;display:flex;border:1.5px solid var(--app-track);border-radius:18px;overflow:hidden}',
    '.sk-left{flex:1.35;min-width:0;display:flex;flex-direction:column;justify-content:space-between;padding:16px;border-right:1.5px solid var(--app-track)}',
    '.sk-title{white-space:nowrap;font-size:52px;flex:none;width:100%;color:var(--app-text);font-family:sans-serif-condensed,sans-serif;font-weight:900;line-height:1.05;overflow:hidden}',
    '.sk-title span{display:inline-block}', '.sk-title b{font-weight:inherit}',
    '.sk-title .run{animation:skrun linear 1.5s infinite}', '.sk-title .run b{padding-right:48px}',
    '.sk-wave{display:flex;align-items:flex-end;gap:2px;height:42px;flex:none}',
    '.sk-wave i{flex:1;background:var(--app-text)}',
    '.sk-right{flex:1;display:flex;align-items:center;justify-content:center;padding:12px}',
    '.sk-right img{display:none;width:100%;height:100%;object-fit:cover;border-radius:12px}',
    '.sk-right svg{width:100%;height:100%;color:var(--app-muted);opacity:.45}',
    '.sk-right.has img{display:block}', '.sk-right.has svg{display:none}',
    '.settings-card{order:2;flex:1.6 0 auto;display:grid;grid-template-rows:1fr 1fr auto;grid-template-columns:1fr 1fr;gap:12px;background:none;border:0;padding:0;margin:0}',
    '.setting-row{display:flex;flex-direction:column;align-items:stretch;justify-content:space-between;gap:10px;margin:0;padding:14px;min-width:0;min-height:0;border:1.5px solid var(--app-track);border-radius:18px}',
    '.setting-label{font-size:12px;font-weight:500;letter-spacing:.06em;text-transform:uppercase;color:var(--app-muted)}',
    '.pill-group{background:none;padding:0;border-radius:0;display:flex;justify-content:center}',
    '.sk-name{text-align:center;font-weight:800;font-size:16px;color:var(--app-text)}',
    '.sk-diff{order:1}', '.sk-mode{order:2}', '.sk-theme{order:3}', '.toggle-row{order:4;justify-content:center}',
    '.sk-speed{order:5;grid-column:1/-1;position:relative}',
    '.sk-diff .pill-group{align-items:flex-end;height:clamp(44px,7.6vh,66px);gap:8px}',
    '.diff-pill{width:25px;padding:0;font-size:0;border-radius:4px 4px 0 0;background:var(--app-accent)!important}',
    '.diff-pill[data-diff=normal]{height:38%}', '.diff-pill[data-diff=hard]{height:69%}', '.diff-pill[data-diff=expert]{height:100%}',
    '.diff-pill.active~.diff-pill{background:var(--app-track)!important}',
    '.sk-mode .pill-group{gap:12px}',
    '.mode-pill{width:48px;height:clamp(44px,7.6vh,66px);padding:0;font-size:0;background:none!important;color:var(--app-muted)!important;opacity:.4}',
    '.mode-pill.active{opacity:1;color:var(--app-text)!important}',
    '.mode-pill svg{width:100%;height:100%}',
    '.sk-theme .pill-group{gap:0}',
    '.theme-pill{width:33px;height:clamp(44px,7.6vh,66px);padding:0;font-size:0;border:2px solid var(--app-accent);border-radius:10px 0 0 10px;background:none!important}',
    '.theme-pill+.theme-pill{border-radius:0 10px 10px 0}',
    '.theme-pill.active{background:var(--app-accent)!important}',
    '.toggle-item{position:relative;width:100%;margin:0;display:block}',
    '.toggle-item input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;z-index:1}',
    '.toggle-item span{display:flex;align-items:center;justify-content:center;gap:6px;min-height:46px;border-radius:12px;border:1.5px solid var(--app-track);color:var(--app-muted);font-size:13px;font-weight:700}',
    '.toggle-item input:checked+span{background:var(--app-accent);border-color:var(--app-accent);color:var(--app-on-accent)}',
    '.sk-speed>.sk-name{position:absolute;right:16px;top:12px;font-weight:500}',
    '.sk-speed .pill-group{position:relative;gap:0;margin-top:8px}',
    '.sk-speed .pill-group:before{content:"";position:absolute;left:8.333%;right:8.1%;top:14px;height:18px;opacity:.6;background:linear-gradient(90deg,var(--app-muted) 2px,transparent 2px) 0 0/4% 100%}',
    '.tempo-pill{position:relative;flex:1;padding:0;display:flex;flex-direction:column;align-items:center;gap:8px;font-size:12px;background:none!important;color:var(--app-muted)!important}',
    '.tempo-pill:before{content:"";width:3px;height:36px;margin:5px 0;border-radius:2px;background:var(--app-muted)}',
    '.tempo-pill.active{color:var(--app-text)!important}',
    '.tempo-pill.active:before{width:6px;height:46px;margin:0;background:var(--app-accent)}',
    '.upload-card{order:3;flex:none;background:none;border:0;padding:0;margin:0}',
    '.upload-hint{display:none}',
    '#btn-pick-song{width:100%;height:64px;border-radius:14px;background:var(--app-accent);color:var(--app-on-accent);box-shadow:none;letter-spacing:.2em;font-size:22px;font-weight:900}',
    '.library-section{order:4}'
  ];
  var extra = [
    'body.sk-bars #screen-home{padding-bottom:var(--safe-bottom)}'
  ];
  var style = document.createElement('style');
  style.textContent = '@keyframes skrun{to{transform:translateX(-50%)}}' + css.map(function (r) {
    var i = r.indexOf('{');
    return r.slice(0, i).split(',').map(function (s) { return H + s; }).join(',') + r.slice(i);
  }).join('').replace('#screen-home {', '#screen-home{') + extra.join('');
  document.head.appendChild(style);

  var bars = [25,45,65,82,62,30,34,62,88,70,48,30,22,52,92,74,55,36,22,49,88,76,62,42,30,62,92,70,45,25];
  var hero = document.createElement('div');
  hero.className = 'sk-hero';
  hero.innerHTML = '<div class="sk-left"><div class="sk-title"></div><div class="sk-wave">' +
    bars.map(function (h) { return '<i style="height:' + h + '%"></i>'; }).join('') +
    '</div></div><div class="sk-right"><img alt=""><svg viewBox="0 0 100 100" fill="none" stroke="currentColor"><circle cx="50" cy="50" r="46" stroke-width="1.5"/><circle cx="50" cy="50" r="41" stroke-dasharray="2 2"/><circle cx="50" cy="50" r="30"/><circle cx="50" cy="50" r="14"/><circle cx="50" cy="50" r="3"/></svg></div>';
  q(H + '.home-content').appendChild(hero);

  var rows = all(H + '.setting-row:not(.toggle-row)');
  ['sk-diff', 'sk-mode', 'sk-speed', 'sk-theme'].forEach(function (c, i) {
    var row = rows[i], name = document.createElement('div');
    row.classList.add(c);
    name.className = 'sk-name';
    row.appendChild(name);
    var sync = function () {
      var on = row.querySelector('.pill.active');
      name.textContent = on ? on.textContent.trim() : '';
    };
    new MutationObserver(sync).observe(row, { subtree: true, attributes: true, attributeFilter: ['class'] });
    sync();
  });

  var svg = function (body, size) {
    return '<svg viewBox="0 0 24 32" width="' + size + '" height="' + size + '" fill="none" stroke="currentColor" stroke-width="2">' + body + '</svg>';
  };
  var icon = function (sel, html) { var el = q(H + sel); if (el) el.insertAdjacentHTML('afterbegin', html); };
  icon('.mode-pill[data-mode=rhythm]', '<svg viewBox="0 0 24 32" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1" y="1" width="22" height="30" rx="3"/><rect x="4" y="7" width="6" height="18"/><path d="M13 1v6h6V1M13 31v-6h6v6"/></svg>');
  icon('.mode-pill[data-mode=classic]', '<svg viewBox="0 0 24 32" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1" y="1" width="22" height="30" rx="3"/><path fill="currentColor" d="M5 1h6v6H5zM13 19h6v6h-6zM5 25h6v6H5z"/><path d="M13 7h6v6h-6zM5 13h6v6H5z"/></svg>');
  var spk = q('#chk-stem-duck + span'), fx = q('#chk-particles + span');
  if (spk) spk.insertAdjacentHTML('afterbegin', svg('<path d="M4 12h4l6-6v20l-6-6H4zM2 6l20 20"/>', 18));
  if (fx) fx.insertAdjacentHTML('afterbegin', svg('<path d="M12 7l2.5 6.500 6.500 2.500-6.500 2.500L12 25l-2.500-6.500L3 16l6.500-2.500z"/>', 20));
  var play = q('#btn-pick-song svg');
  if (play) play.outerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M6 3l15 9-15 9z"/></svg>';

  var title = hero.querySelector('.sk-title');
  var song = '';
  // one line; a name too long for the box slides along in a loop
  var fit = function () {
    if (!title.clientWidth) return; // the home page is not on screen
    title.textContent = '';
    var line = document.createElement('span'), part = document.createElement('b');
    part.textContent = song;
    line.appendChild(part);
    title.appendChild(line);
    if (part.offsetWidth <= title.clientWidth) return;
    line.appendChild(part.cloneNode(true));
    line.className = 'run';
    line.style.animationDuration = Math.max(6, (part.offsetWidth + 48) / 45) + 's';
  };
  window.addEventListener('resize', fit);
  window.__skin = {
    song: function (name) { song = name; fit(); },
    cover: function (src) {
      var box = hero.querySelector('.sk-right'), img = box.querySelector('img');
      img.onload = function () { box.classList.add('has'); };
      img.onerror = function () { box.classList.remove('has'); };
      img.src = src;
    }
  };
})()`;
