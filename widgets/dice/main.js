// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Lantern Table's theme, dice and icons, shared by every widget in the pack.
var LT = (function () {
  var root = document.documentElement;
  var WOOD = { oak: ['#5A4230', '#42301F'], walnut: ['#33211A', '#21140F'], ash: ['#4A4036', '#352D25'] };
  function theme(f) {
    var set = function (k, v) { root.style.setProperty(k, v); };
    var w = WOOD[String(f.wood || 'oak').toLowerCase()] || WOOD.oak;
    set('--wood1', w[0]); set('--wood2', w[1]);
    set('--amber', /^#[0-9a-f]{3,8}$/i.test(String(f.amber || '').trim()) ? f.amber.trim() : '#F2A93B');
    set('--po', String(Math.max(0.6, Math.min(1, (+f.plateOpacity || 100) / 100))));
    set('--s', String(Math.max(0.8, Math.min(1.3, (+f.textSize || 100) / 100))));
  }
  Kit.onFields(theme);

  // dice outlines on a 24 board: d4 triangle, d6 square, d8 diamond, d10 kite, d12 pentagon, d20 hexagon
  var SHAPES = {
    4: '12,2.5 22.5,21 1.5,21', 6: '3.5,3.5 20.5,3.5 20.5,20.5 3.5,20.5', 8: '12,1.5 22,12 12,22.5 2,12',
    10: '12,1.5 21,9 12,22.5 3,9', 12: '12,1.5 22,9 18.5,21.5 5.5,21.5 2,9', 20: '12,1.5 21.5,6.8 21.5,17.2 12,22.5 2.5,17.2 2.5,6.8'
  };
  var KIND_DIE = { follow: 4, sub: 6, paid: 8, cheer: 12, raid: 20, redeem: 10 };
  function shapeFor(sides) { return sides <= 4 ? 4 : sides <= 6 ? 6 : sides <= 8 ? 8 : sides <= 10 ? 10 : sides <= 12 ? 12 : 20; }
  // a die badge for an event kind (the small round icon with its polygon and number)
  function dieIcon(kind, numbered) {
    var n = KIND_DIE[kind] || 6;
    var y = n === 10 ? '13.5' : n === 4 ? '17.4' : '15.2';
    var fs = n === 10 ? '7.5' : '8.5';
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="' + SHAPES[n] + '"/>' +
      (numbered === false ? '' : '<text x="12" y="' + y + '" text-anchor="middle" font-size="' + fs + '">' + n + '</text>') + '</svg>';
  }
  // the same polygon scaled to a 100 board, for rolled dice
  function bigPoints(sides) {
    return SHAPES[shapeFor(sides)].split(' ').map(function (p) {
      var a = p.split(','); return (a[0] * 100 / 24).toFixed(1) + ',' + (a[1] * 100 / 24).toFixed(1);
    }).join(' ');
  }
  var ink = ['#8EC9E8', '#F09A9A', '#C6AAF0', '#A9D39A', '#E9C77B'];
  function nameColour(n) {
    var h = 0;
    for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
    return ink[h % ink.length];
  }
  var badges = {
    host: 'M7 2 H13 M5 5 H15 V14 H5Z M7 14 V18 H13 V14',
    mod: 'M10 2 L17 5 V10 C17 14 14 17 10 18 C6 17 3 14 3 10 V5Z',
    vip: 'M5 3 H15 L18 8 L10 18 L2 8Z',
    sub: 'M10 2 A8 8 0 1 0 10 18 A8 8 0 1 0 10 2'
  };
  function badgePath(b) { return badges[b] || ''; }
  function deed(e) {
    var k = Kit.kind(e), a = Kit.amount(e);
    switch (k) {
      case 'follow': return 'pulled up a chair';
      case 'sub': return a ? 'subscribed, ' + a : 'subscribed';
      case 'paid': return 'tipped ' + a;
      case 'cheer': return 'cheered ' + a;
      case 'raid': return 'raided with ' + ((e.kind && e.kind.viewers) || 0);
      case 'redeem': return 'redeemed ' + (e.headline || e.text || 'a reward');
      default: return '';
    }
  }
  return { dieIcon: dieIcon, shapeFor: shapeFor, bigPoints: bigPoints, nameColour: nameColour, badgePath: badgePath, deed: deed, kindDie: KIND_DIE };
})();

// Lantern Table dice roller: a chat command ("!roll 2d6+1", the command and who may roll are
// settings) and the table's own buttons. The dice tumble in, the total glows, and the last few
// rolls sit below on paper notes. Rolls are kept in Lightair's storage, so a reload keeps them.
var COLOURS = { bone: ['#EFE6D2', '#15100C'], ember: ['#B5442B', '#F6E7D0'], jade: ['#2F7A62', '#EFE6D2'], midnight: ['#28304F', '#F2A93B'] };
var G = { tl: [25, 25], tr: [75, 25], ml: [25, 50], mr: [75, 50], bl: [25, 75], br: [75, 75], c: [50, 50] };
var FACE = { 1: ['c'], 2: ['tl', 'br'], 3: ['tl', 'c', 'br'], 4: ['tl', 'tr', 'bl', 'br'], 5: ['tl', 'tr', 'c', 'bl', 'br'], 6: ['tl', 'tr', 'ml', 'mr', 'bl', 'br'] };
var SIZES = [100, 100, 84, 68, 56, 44, 40, 36];
var rolls = [], drawnAt = null, drawnKey = null, lastRoll = {}, seen = {};

function parse(text) {
  var s = String(text || '').toLowerCase().replace(/\s+/g, '');
  if (!s) s = '1d20';
  var terms = [], mod = 0, pos = 0, dice = 0, first = true, m;
  while (pos < s.length) {
    m = /^([+-]?)(?:(\d*)d(\d+)|(\d+))/.exec(s.slice(pos));
    if (!m || (!first && !m[1])) return null;
    pos += m[0].length; first = false;
    var sign = m[1] === '-' ? -1 : 1;
    if (m[3]) {
      var n = m[2] === '' ? 1 : +m[2], sd = +m[3];
      dice += n;
      if (n < 1 || sd < 2 || sd > 1000 || dice > 100) return null;
      terms.push({ n: n, s: sd, sign: sign });
    } else {
      mod += sign * +m[4];
      if (Math.abs(mod) > 10000) return null;
    }
  }
  return terms.length ? { terms: terms, mod: mod } : null;
}
function label(p) {
  var s = p.terms.map(function (t) { return (t.sign < 0 ? '-' : '+') + t.n + 'd' + t.s; }).join('').replace(/^\+/, '');
  return s + (p.mod ? (p.mod > 0 ? '+' : '-') + Math.abs(p.mod) : '');
}
function throwDice(name, text) {
  var p = parse(text);
  if (!p) return false;
  var dice = [], total = p.mod;
  p.terms.forEach(function (t) {
    for (var i = 0; i < t.n; i++) {
      var v = 1 + Math.floor(Math.random() * t.s);
      dice.push({ s: t.s, v: v, neg: t.sign < 0 });
      total += t.sign * v;
    }
  });
  rolls.push({ at: Date.now() + Math.random(), name: name, expr: label(p), dice: dice, mod: p.mod, total: total });
  rolls = rolls.slice(-6);
  Kit.put('rolls', rolls);
  draw(true);
  return true;
}
function allowed(e, who) {
  var r = Kit.roles(e);
  if (who === 'mods') return r.indexOf('moderator') >= 0 || r.indexOf('broadcaster') >= 0;
  if (who === 'subs') return ['subscriber', 'member', 'vip', 'moderator', 'broadcaster'].some(function (x) { return r.indexOf(x) >= 0; });
  return true;
}
lightair.on('event', function (e) {
  if (Kit.kind(e) !== 'message' || !e.user || seen[e.id]) return;
  var f = Kit.fields(), cmd = String(f.command || '!roll').trim().toLowerCase(), text = String(e.text || '').trim();
  if (!cmd || text.toLowerCase().indexOf(cmd) !== 0) return;
  var rest = text.slice(cmd.length);
  if (rest && !/^\s/.test(rest)) return;
  seen[e.id] = true;
  if (!allowed(e, f.whoCanRoll)) return;
  var key = e.platform + ':' + e.user.id, now = Date.now();
  if (lastRoll[key] && now - lastRoll[key] < Math.max(0, +f.cooldown || 0) * 1000) return;
  var arg = rest.trim();
  if (!throwDice(Kit.name(e), arg) && !(arg.indexOf(' ') > 0 && throwDice(Kit.name(e), arg.split(/\s+/)[0]))) return;
  lastRoll[key] = now;
});
lightair.on('button', function (b) {
  var f = Kit.fields();
  if (b === 'roll') throwDice(f.tableName || 'The table', f.tableDice || '2d6+1');
  if (b === 'd20') throwDice(f.tableName || 'The table', '1d20');
  if (b === 'clear') { rolls = []; Kit.put('rolls', rolls); draw(false); }
});

function dieSvg(d, size, c) {
  var inner = '';
  if (d.s === 6) {
    inner = '<rect x="5" y="5" width="90" height="90" rx="16" fill="' + c[0] + '" stroke="#15100C" stroke-width="3"/>' +
      FACE[d.v].map(function (k) { return '<circle cx="' + G[k][0] + '" cy="' + G[k][1] + '" r="8.5" fill="' + c[1] + '"/>'; }).join('');
  } else {
    var sh = LT.shapeFor(d.s);
    var fs = sh === 4 ? (d.v >= 100 ? 24 : d.v >= 10 ? 30 : 38) : (d.v >= 100 ? 30 : d.v >= 10 ? 38 : 46);
    var ty = sh === 4 ? 64 : sh === 10 ? 46 : 51;
    inner = '<polygon points="' + LT.bigPoints(d.s) + '" fill="' + c[0] + '" stroke="#15100C" stroke-width="3" stroke-linejoin="round"/>' +
      '<text x="50" y="' + ty + '" font-size="' + fs + '" fill="' + c[1] + '">' + d.v + '</text>';
  }
  return '<svg viewBox="0 0 100 100" width="' + size + '" height="' + size + '" role="img" aria-label="d' + d.s + ' showing ' + d.v + '">' + inner + '</svg>';
}
function draw(animate) {
  var f = Kit.fields(), colKey = String(f.diceColour || 'bone').toLowerCase(), c = COLOURS[colKey] || COLOURS.bone;
  var cmd = f.command || '!roll', who = { everyone: 'everyone can roll', subs: 'subs, VIPs and mods can roll', mods: 'mods can roll' }[f.whoCanRoll || 'everyone'];
  document.getElementById('hint').textContent = cmd + ' 2d6+1 in chat, ' + who;
  var cur = rolls[rolls.length - 1], row = document.getElementById('row');
  if (!cur) {
    document.getElementById('who').textContent = 'The dice await';
    document.getElementById('expr').textContent = '';
    document.getElementById('tag').textContent = '';
    row.innerHTML = '<div class="dg ghost">' + [1, 4].map(function (v) { return '<div class="die" style="width:100px;height:100px">' + dieSvg({ s: 6, v: v }, 100, c) + '</div>'; }).join('') + '</div>';
    document.getElementById('chips').innerHTML = '';
    drawnAt = null;
    drawnKey = null;
    return;
  }
  document.getElementById('who').textContent = cur.name + ' rolls';
  document.getElementById('expr').textContent = cur.expr;
  var nat = cur.dice.length === 1 && cur.dice[0].s === 20 ? (cur.dice[0].v === 20 ? 'Natural 20!' : cur.dice[0].v === 1 ? 'Natural 1' : '') : '';
  document.getElementById('tag').textContent = nat;
  var key = cur.at + '|' + colKey;
  if (key !== drawnKey) {
    var fresh = !!animate && cur.at !== drawnAt, n = cur.dice.length, size = SIZES[Math.min(n, 8) - 1];
    var step = n > 1 ? Math.min(0.15, 0.3 / (n - 1)) : 0;
    var html = '';
    if (n <= 8) {
      html += '<div class="dg">' + cur.dice.map(function (d, i) {
        return '<div class="die' + (fresh ? ' tumble' : '') + '" style="width:' + size + 'px;height:' + size + 'px' + (fresh ? ';animation-delay:' + (i * step).toFixed(2) + 's' : '') + '">' + dieSvg(d, size, c) + '</div>';
      }).join('') + '</div>';
    } else {
      html += '<span class="mute more">' + n + ' dice</span>';
    }
    if (cur.mod) html += '<span class="mar mute mod">' + (cur.mod > 0 ? '+ ' : '− ') + Math.abs(cur.mod) + '</span>';
    if (n > 1 || cur.mod) html += '<span class="mute eq">=</span>';
    var t = String(cur.total), cls = t.length >= 4 ? ' l' : t.length >= 3 ? ' m' : '';
    var td = Math.min(0.6, (Math.min(n, 8) - 1) * step + 0.35).toFixed(2);
    html += '<div class="mar total' + cls + (fresh ? ' fresh' : '') + '" style="--td:' + td + 's">' + Kit.esc(t) + '</div>';
    row.innerHTML = html;
    drawnAt = cur.at;
    drawnKey = key;
  }
  document.getElementById('chips').innerHTML = rolls.slice(0, -1).slice(-3).reverse().map(function (r) {
    return '<span class="note chip">' + Kit.esc(r.name) + '  ' + Kit.esc(r.expr) + ': ' + Kit.esc(r.total) + '</span>';
  }).join('');
}
lightair.on('load', function () {
  var kept = Kit.get('rolls', []);
  rolls = Array.isArray(kept) ? kept.slice(-6) : [];
  draw(false);
});
Kit.onFields(function () { draw(false); });
