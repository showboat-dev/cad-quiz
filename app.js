(function () {
  'use strict';

  var BANKS = window.BANKS || [];
  var KEY_PREFIX = 'cadquiz.v1.';
  var EXCLUDED_KEY = 'cadquiz.v1.excluded';
  var app = document.getElementById('app');

  var state = {
    view: 'home',      // home | quiz
    bankId: null,
    filter: 'all',     // all | todo | wrong
    shuffle: false,
    language: 'both',  // both | zh | en
    order: [],         // 当前列表中的题目下标（相对 bank.questions）
    pos: 0,            // 当前在 order 中的位置
    picked: [],        // 当前题已选字母
    excluded: {},      // { questionId: [letter] }
    revealed: false,   // 当前题是否已作答并显示结果
    results: {}        // { questionId: { ok, picked } }
  };

  /* ---------- 工具 ---------- */

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function loadExcluded() {
    try {
      var saved = JSON.parse(localStorage.getItem(EXCLUDED_KEY));
      return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    } catch (e) { return {}; }
  }

  /* ---------- 云端同步（服务器 SQLite 保存） ---------- */

  var API_BASE = 'api/data';

  // 把一条记录写到服务器；失败时静默忽略，本地 localStorage 仍然有效
  function remoteSet(key, value) {
    try {
      fetch(API_BASE + '/' + encodeURIComponent(key), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: value,
        keepalive: true
      }).catch(function () {});
    } catch (e) { /* 忽略 */ }
  }

  // 启动时从服务器拉取全部记录写入本地；本地有而服务器没有的，上传到服务器
  function syncFromServer() {
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 3000);
    return fetch(API_BASE, ctrl ? { signal: ctrl.signal } : undefined)
      .then(function (r) { clearTimeout(timer); if (!r.ok) throw new Error('bad status'); return r.json(); })
      .then(function (remote) {
        Object.keys(remote).forEach(function (k) {
          try { localStorage.setItem(k, remote[k]); } catch (e) {}
        });
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i);
          if (k && k.indexOf('cadquiz.v1.') === 0 && !Object.prototype.hasOwnProperty.call(remote, k)) {
            remoteSet(k, localStorage.getItem(k));
          }
        }
      })
      .catch(function () { clearTimeout(timer); /* 服务器不可用时使用本地缓存 */ });
  }

  // 题库：优先从服务器读取；没有服务器时（如 GitHub Pages）使用 data/banks.js 中的静态副本
  function loadBanks() {
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 5000);
    return fetch('api/banks', ctrl ? { signal: ctrl.signal } : undefined)
      .then(function (r) { clearTimeout(timer); if (!r.ok) throw new Error('bad status'); return r.json(); })
      .then(function (list) { if (Array.isArray(list) && list.length) BANKS = list; })
      .catch(function () { clearTimeout(timer); /* 使用静态副本 */ });
  }

  function saveExcluded() {
    var s = JSON.stringify(state.excluded);
    try { localStorage.setItem(EXCLUDED_KEY, s); }
    catch (e) { /* 无痕模式等情况下忽略 */ }
    remoteSet(EXCLUDED_KEY, s);
  }

  // 转义后再把 URL 变成链接
  function linkify(text) {
    return esc(text).replace(/(https?:\/\/[^\s<]+)/g, function (u) {
      return '<a href="' + u + '" target="_blank" rel="noopener">' + u + '</a>';
    });
  }

  function currentBank() {
    for (var i = 0; i < BANKS.length; i++) if (BANKS[i].id === state.bankId) return BANKS[i];
    return null;
  }

  function loadResults(bankId) {
    try { return JSON.parse(localStorage.getItem(KEY_PREFIX + bankId)) || {}; }
    catch (e) { return {}; }
  }

  function saveResults() {
    var key = KEY_PREFIX + state.bankId;
    var s = JSON.stringify(state.results);
    try { localStorage.setItem(key, s); }
    catch (e) { /* 无痕模式等情况下忽略 */ }
    remoteSet(key, s);
  }

  function sameSet(a, b) {
    if (a.length !== b.length) return false;
    var sa = a.slice().sort().join('');
    var sb = b.slice().sort().join('');
    return sa === sb;
  }

  function shuffled(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function stats(bank) {
    var r = loadResults(bank.id);
    var done = 0, ok = 0;
    Object.keys(r).forEach(function (id) { done++; if (r[id].ok) ok++; });
    return { done: done, ok: ok, wrong: done - ok, total: bank.questions.length };
  }

  /* ---------- 列表 ---------- */

  function buildOrder() {
    var bank = currentBank();
    var idx = [];
    bank.questions.forEach(function (q, i) {
      var r = state.results[q.id];
      if (state.filter === 'todo' && r) return;
      if (state.filter === 'wrong' && !(r && !r.ok)) return;
      idx.push(i);
    });
    state.order = state.shuffle ? shuffled(idx) : idx;
    state.pos = 0;
    loadCurrent();
  }

  function currentQuestion() {
    var bank = currentBank();
    if (!bank || !state.order.length) return null;
    return bank.questions[state.order[state.pos]];
  }

  // 切换到当前位置的题目：如果做过，直接显示结果
  function loadCurrent() {
    var q = currentQuestion();
    var r = q && state.results[q.id];
    state.picked = r ? r.picked.slice() : [];
    state.revealed = !!r;
  }

  /* ---------- 动作 ---------- */

  /* ---------- 路由（URL hash） ---------- */
  // #/                 首页
  // #/bank/<id>        题库（默认第一题）
  // #/bank/<id>/q/<n>  第 n 题，n 为题库中的原始序号（从 1 开始），与乱序、筛选无关

  function parseHash() {
    var m = /^#\/bank\/([^\/]+)(?:\/q\/(\d+))?$/.exec(location.hash);
    if (!m) return { view: 'home' };
    var bankId = decodeURIComponent(m[1]);
    if (!BANKS.some(function (b) { return b.id === bankId; })) return { view: 'home' };
    return { view: 'quiz', bankId: bankId, qNum: m[2] ? parseInt(m[2], 10) : null };
  }

  function routeHash() {
    if (state.view !== 'quiz') return '#/';
    var h = '#/bank/' + encodeURIComponent(state.bankId);
    if (state.order.length) h += '/q/' + (state.order[state.pos] + 1);
    return h;
  }

  // replace=true 只替换当前历史记录（用于筛选、乱序等不切题的变化）
  function syncHash(replace) {
    var h = routeHash();
    if (location.hash === h) return;
    if (replace) history.replaceState(null, '', h);
    else history.pushState(null, '', h);
  }

  // 进入题库：重置筛选，构建顺序
  function enterBank(id) {
    state.view = 'quiz';
    state.bankId = id;
    state.results = loadResults(id);
    state.filter = 'all';
    buildOrder();
  }

  // 定位到题库中的原始序号 origIdx；若被当前筛选排除，则切回全部
  function showQuestion(origIdx) {
    var idx = state.order.indexOf(origIdx);
    if (idx < 0) {
      state.filter = 'all';
      buildOrder();
      idx = state.order.indexOf(origIdx);
    }
    if (idx >= 0) { state.pos = idx; loadCurrent(); }
  }

  // 根据当前 hash 更新界面（启动、前进后退、手动改 hash 时调用）
  function applyRoute() {
    var r = parseHash();
    if (r.view === 'home') {
      state.view = 'home';
    } else {
      if (state.view !== 'quiz' || state.bankId !== r.bankId) {
        enterBank(r.bankId);
      }
      if (r.qNum) showQuestion(r.qNum - 1);
    }
    render();
    syncHash(true); // 规范化网址，例如 q 超出范围时修正
  }

  function openBank(id) {
    enterBank(id);
    syncHash(false);
    render();
    window.scrollTo(0, 0);
  }

  function goHome() {
    state.view = 'home';
    syncHash(false);
    render();
  }

  function pick(letter) {
    var q = currentQuestion();
    if (!q || state.revealed || (state.excluded[q.id] || []).indexOf(letter) >= 0) return;
    if (q.multi) {
      var i = state.picked.indexOf(letter);
      if (i >= 0) state.picked.splice(i, 1); else state.picked.push(letter);
      state.picked.sort();
      render();
    } else {
      state.picked = [letter];
      submit();
    }
  }

  function toggleExclude(letter) {
    var q = currentQuestion();
    if (!q || state.revealed || !q.options.some(function (o) { return o.k === letter; })) return;
    var excluded = (state.excluded[q.id] || []).slice();
    var i = excluded.indexOf(letter);
    if (i >= 0) excluded.splice(i, 1);
    else {
      excluded.push(letter);
      state.picked = state.picked.filter(function (picked) { return picked !== letter; });
    }
    if (excluded.length) state.excluded[q.id] = excluded;
    else delete state.excluded[q.id];
    saveExcluded();
    render();
  }

  function submit() {
    var q = currentQuestion();
    if (!q || state.revealed || !state.picked.length) return;
    var ok = sameSet(state.picked, q.answer);
    state.results[q.id] = { ok: ok, picked: state.picked.slice() };
    saveResults();
    state.revealed = true;
    render();
  }

  function retry() {
    state.picked = [];
    state.revealed = false;
    render();
  }

  function go(delta) {
    var n = state.pos + delta;
    if (n < 0 || n >= state.order.length) return;
    state.pos = n;
    loadCurrent();
    syncHash(false);
    render();
    window.scrollTo(0, 0);
  }

  function jumpTo(value) {
    var n = parseInt(value, 10);
    if (!n || n < 1 || n > state.order.length) return;
    state.pos = n - 1;
    loadCurrent();
    syncHash(false);
    render();
  }

  function setFilter(f) {
    state.filter = f;
    buildOrder();
    syncHash(true);
    render();
  }

  function toggleShuffle() {
    state.shuffle = !state.shuffle;
    buildOrder();
    syncHash(true);
    render();
  }

  function resetProgress() {
    if (!window.confirm('确定清空本题库的所有答题记录吗？')) return;
    state.results = {};
    currentBank().questions.forEach(function (q) { delete state.excluded[q.id]; });
    saveExcluded();
    saveResults();
    buildOrder();
    syncHash(true);
    render();
  }

  /* ---------- 渲染 ---------- */

  function renderHome() {
    var cards = BANKS.map(function (b) {
      var s = stats(b);
      var pct = s.total ? Math.round(s.done / s.total * 100) : 0;
      var acc = s.done ? Math.round(s.ok / s.done * 100) + '%' : '—';
      return '' +
        '<button class="bank" data-bank="' + esc(b.id) + '">' +
          '<div class="bank-head">' +
            '<span class="bank-name">' + esc(b.name) + '</span>' +
            '<span class="bank-src">' + s.total + ' 题 · ' + esc(b.source) + '</span>' +
          '</div>' +
          '<div class="bar"><span style="width:' + pct + '%"></span></div>' +
          '<div class="bank-stat">' +
            '<span>已做 <b>' + s.done + '</b> / ' + s.total + '</span>' +
            '<span>正确率 <b>' + acc + '</b></span>' +
            '<span>错题 <b>' + s.wrong + '</b></span>' +
          '</div>' +
        '</button>';
    }).join('');

    app.innerHTML = '' +
      '<div class="wrap home">' +
        '<h1>CAD 刷题</h1>' +
        '<p class="sub">ServiceNow Certified Application Developer 练习</p>' +
        '<div class="bank-list">' + cards + '</div>' +
      '</div>';
  }

  function renderQuiz() {
    var bank = currentBank();
    var s = stats(bank);
    var total = state.order.length;
    var q = currentQuestion();
    var wrongCount = s.wrong;

    var seg = [
      ['all', '全部'],
      ['todo', '未做'],
      ['wrong', '错题 ' + wrongCount]
    ].map(function (f) {
      return '<button data-filter="' + f[0] + '" class="' + (state.filter === f[0] ? 'on' : '') + '">' + f[1] + '</button>';
    }).join('');

    var header = '' +
      '<div class="topbar">' +
        '<button class="link" data-act="home">← 题库列表</button>' +
        '<span class="title">' + esc(bank.name) + '</span>' +
        '<span class="progress">已做 ' + s.done + ' / ' + s.total + '</span>' +
        '<button class="link" data-act="reset">重置</button>' +
      '</div>';

    var tools = '' +
      '<div class="tools">' +
        '<div class="seg">' + seg + '</div>' +
        '<div class="language-switch" role="group" aria-label="题目语言">' +
          '<button type="button" data-lang="both" aria-pressed="' + (state.language === 'both') + '" class="' + (state.language === 'both' ? 'on' : '') + '">中英</button>' +
          '<button type="button" data-lang="zh" aria-pressed="' + (state.language === 'zh') + '" class="' + (state.language === 'zh' ? 'on' : '') + '">中文</button>' +
          '<button type="button" data-lang="en" aria-pressed="' + (state.language === 'en') + '" class="' + (state.language === 'en' ? 'on' : '') + '">EN</button>' +
        '</div>' +
        '<label class="toggle"><input type="checkbox" data-act="shuffle"' + (state.shuffle ? ' checked' : '') + '> 随机顺序</label>' +
        '<div class="jump">' +
          '<input type="number" min="1" max="' + Math.max(total, 1) + '" id="jumpInput" placeholder="题号">' +
          '<button data-act="jump">跳转</button>' +
        '</div>' +
      '</div>';

    var body;
    if (!q) {
      var msg = state.filter === 'wrong' ? '没有错题，继续保持！' :
                state.filter === 'todo' ? '这个题库已全部做完 🎉' : '没有题目';
      body = '<div class="card empty">' + msg + '</div>';
    } else {
      body = renderCard(q, total) + renderPager(total);
    }

    app.innerHTML = '<div class="wrap" data-language="' + state.language + '">' + header + tools + body + '</div>';
  }

  function setLanguage(language) {
    if (['both', 'zh', 'en'].indexOf(language) < 0) return;
    state.language = language;
    render();
  }

  function renderCard(q, total) {
    var opts = q.options.map(function (o) {
      var cls = ['opt'];
      var isPicked = state.picked.indexOf(o.k) >= 0;
      var isAnswer = q.answer.indexOf(o.k) >= 0;
      var isExcluded = (state.excluded[q.id] || []).indexOf(o.k) >= 0;
      if (state.revealed) {
        if (isAnswer) cls.push('ok');
        else if (isPicked) cls.push('bad');
      } else if (isPicked) {
        cls.push('sel');
      }
      if (isExcluded && !state.revealed) cls.push('excluded');
      return '' +
        '<li class="option-row"><button class="' + cls.join(' ') + '" data-opt="' + esc(o.k) + '"' +
          (state.revealed || isExcluded ? ' disabled' : '') + '>' +
          '<span class="k">' + esc(o.k) + '</span>' +
          '<span class="t"><span class="english" lang="en">' + esc(o.t) + '</span><span class="chinese" lang="zh-CN">' + esc(o.zh || '') + '</span></span>' +
        '</button>' +
        (state.revealed
          ? (isExcluded ? '<span class="excluded-tag">已排除</span>' : '')
          : '<button type="button" class="exclude-btn' + (isExcluded ? ' on' : '') + '" data-exclude="' + esc(o.k) + '" aria-label="' + (isExcluded ? '恢复' : '排除') + '选项 ' + esc(o.k) + '" aria-pressed="' + isExcluded + '">' + (isExcluded ? '恢复' : '排除') + '</button>') +
        '</li>';
    }).join('');

    var pos = state.pos + 1;
    var tag = q.multi
      ? '<span class="tag multi">多选 · 选 ' + q.answer.length + ' 项</span>'
      : '<span class="tag">单选</span>';

    var submitRow = (q.multi && !state.revealed)
      ? '<div class="submit-row"><button class="btn primary" data-act="submit"' +
        (state.picked.length ? '' : ' disabled') + '>提交答案</button></div>'
      : '';

    var result = '';
    if (state.revealed) {
      var r = state.results[q.id];
      var ok = r ? r.ok : false;
      var ans = q.answer.join(', ');
      result = '' +
        '<div class="result ' + (ok ? 'ok' : 'bad') + '">' +
          '<span>' + (ok ? '<b>回答正确 ✓</b>' : '<b>回答错误 ✗</b>　正确答案：<b>' + esc(ans) + '</b>') + '</span>' +
          '<button class="link" data-act="retry">重做本题</button>' +
        '</div>';
    }

    var extra = '';
    if (state.revealed) {
      if (q.notes) {
        extra += '<div class="notes"><span class="label">解析 / 说明</span><span class="english" lang="en">' + linkify(q.notes) + '</span><span class="chinese" lang="zh-CN">' + linkify(q.notesZh || '') + '</span></div>';
      }
      if (q.ref && q.ref.length) {
        extra += '<div class="notes"><span class="label">参考链接</span><ul class="refs">' +
          q.ref.map(function (u) {
            return '<li><a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(u) + '</a></li>';
          }).join('') + '</ul></div>';
      }
    }

    return '' +
      '<article class="card" id="questionCard">' +
        '<div class="meta">' +
          '<span>第 ' + pos + ' / ' + total + ' 题</span>' +
          '<span class="meta-actions">' + tag +
            '<button class="btn shot" type="button" data-act="shot">截图问 AI</button>' +
          '</span>' +
        '</div>' +
        '<p class="qtext"><span class="english" lang="en">' + esc(q.q) + '</span><span class="chinese" lang="zh-CN">' + esc(q.qZh || '') + '</span></p>' +
        '<ul class="opts">' + opts + '</ul>' +
        submitRow + result + extra +
      '</article>';
  }

  function renderPager(total) {
    return '' +
      '<nav class="pager">' +
        '<button class="btn" data-act="prev"' + (state.pos === 0 ? ' disabled' : '') + '>← 上一题</button>' +
        '<span class="hint"><kbd>A</kbd>-<kbd>H</kbd> 选择 · <kbd>Enter</kbd> 提交/下一题 · <kbd>←</kbd><kbd>→</kbd> 切换</span>' +
        '<button class="btn primary" data-act="next"' + (state.pos >= total - 1 ? ' disabled' : '') + '>下一题 →</button>' +
      '</nav>';
  }

  function render() {
    if (state.view === 'home') renderHome(); else renderQuiz();
  }

  function canvasToBlob(canvas) {
    return new Promise(function (resolve) {
      canvas.toBlob(function (blob) { resolve(blob); }, 'image/png');
    });
  }

  function shotFileName() {
    var bank = currentBank();
    var q = currentQuestion();
    return (bank ? bank.id : 'cad') + '-' + (q ? q.id : 'question') + '.png';
  }

  var shotKeyHandler = null;

  function closeShotModal() {
    var modal = document.getElementById('shotModal');
    if (modal) modal.remove();
    if (shotKeyHandler) {
      document.removeEventListener('keydown', shotKeyHandler);
      shotKeyHandler = null;
    }
  }

  function showShotModal(canvas) {
    closeShotModal();
    var url = canvas.toDataURL('image/png');
    var modal = document.createElement('div');
    modal.id = 'shotModal';
    modal.className = 'shot-modal';
    modal.innerHTML = '' +
      '<div class="shot-dialog" role="dialog" aria-modal="true" aria-label="题目截图">' +
        '<div class="shot-head">' +
          '<strong>题目截图</strong>' +
          '<button class="link" type="button" data-shot="close">关闭</button>' +
        '</div>' +
        '<p class="shot-tip" data-shot="tip">把这张图粘贴到对话里，就可以问 AI。</p>' +
        '<img class="shot-preview" alt="当前题目截图">' +
        '<div class="shot-actions">' +
          '<button class="btn primary" type="button" data-shot="copy">复制图片</button>' +
          '<button class="btn" type="button" data-shot="save">下载 PNG</button>' +
        '</div>' +
      '</div>';
    modal.querySelector('.shot-preview').src = url;
    document.body.appendChild(modal);

    function setTip(text) {
      var tip = modal.querySelector('[data-shot="tip"]');
      if (tip) tip.textContent = text;
    }

    function savePng() {
      var a = document.createElement('a');
      a.href = url;
      a.download = shotFileName();
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTip('已开始下载。也可以在图片上右键复制，再粘贴给 AI。');
    }

    function copyPng() {
      if (!navigator.clipboard || !window.ClipboardItem) {
        setTip('这个环境不能直接复制图片。请下载 PNG，或在图片上右键复制。');
        return;
      }
      // ClipboardItem 必须在点击当刻创建，图片数据可以稍后就绪
      var item = new ClipboardItem({ 'image/png': canvasToBlob(canvas) });
      navigator.clipboard.write([item]).then(function () {
        setTip('已复制到剪贴板，到对话框里粘贴即可。');
      }).catch(function () {
        setTip('这个环境不能直接复制图片。请下载 PNG，或在图片上右键复制。');
      });
    }

    modal.addEventListener('click', function (e) {
      if (e.target === modal) return closeShotModal();
      var hit = e.target.closest('[data-shot]');
      if (!hit) return;
      var act = hit.getAttribute('data-shot');
      if (act === 'close') closeShotModal();
      else if (act === 'save') savePng();
      else if (act === 'copy') copyPng();
    });

    shotKeyHandler = function (e) {
      if (e.key === 'Escape') closeShotModal();
    };
    document.addEventListener('keydown', shotKeyHandler);
  }

  function captureQuestion() {
    var card = document.getElementById('questionCard');
    var btn = card && card.querySelector('[data-act="shot"]');
    if (!card || !window.html2canvas) {
      window.alert('截图组件还没加载好，请刷新页面后再试。');
      return;
    }
    if (btn) {
      btn.disabled = true;
      btn.textContent = '截图中…';
    }
    window.html2canvas(card, {
      backgroundColor: '#ffffff',
      scale: 2,
      logging: false,
      onclone: function (doc) {
        var shot = doc.querySelector('[data-act="shot"]');
        if (shot) shot.remove();
      }
    }).then(function (canvas) {
      showShotModal(canvas);
    }).catch(function () {
      window.alert('截图失败，请重试。');
    }).then(function () {
      var again = document.querySelector('#questionCard [data-act="shot"]');
      if (again) {
        again.disabled = false;
        again.textContent = '截图问 AI';
      }
    });
  }

  /* ---------- 事件 ---------- */

  app.addEventListener('click', function (e) {
    var t = e.target.closest('[data-bank],[data-filter],[data-act],[data-opt],[data-lang],[data-exclude]');
    if (!t) return;
    if (t.hasAttribute('data-bank')) return openBank(t.getAttribute('data-bank'));
    if (t.hasAttribute('data-filter')) return setFilter(t.getAttribute('data-filter'));
    if (t.hasAttribute('data-exclude')) return toggleExclude(t.getAttribute('data-exclude'));
    if (t.hasAttribute('data-opt')) return pick(t.getAttribute('data-opt'));
    if (t.hasAttribute('data-lang')) return setLanguage(t.getAttribute('data-lang'));
    var act = t.getAttribute('data-act');
    if (act === 'home') goHome();
    else if (act === 'prev') go(-1);
    else if (act === 'next') go(1);
    else if (act === 'submit') submit();
    else if (act === 'retry') retry();
    else if (act === 'reset') resetProgress();
    else if (act === 'jump') jumpTo(document.getElementById('jumpInput').value);
    else if (act === 'shot') captureQuestion();
  });

  app.addEventListener('change', function (e) {
    if (e.target.getAttribute('data-act') === 'shuffle') toggleShuffle();
  });

  app.addEventListener('keydown', function (e) {
    if (e.target.id === 'jumpInput' && e.key === 'Enter') jumpTo(e.target.value);
  });

  document.addEventListener('keydown', function (e) {
    if (document.getElementById('shotModal')) return;
    if (state.view !== 'quiz') return;
    if (e.target && (e.target.tagName === 'INPUT' || e.altKey || e.ctrlKey || e.metaKey)) return;
    var key = e.key;
    if (key === 'ArrowLeft') { go(-1); return; }
    if (key === 'ArrowRight') { go(1); return; }
    if (key === 'Enter') {
      var q = currentQuestion();
      if (!q) return;
      if (state.revealed) go(1); else submit();
      return;
    }
    if (/^[a-hA-H]$/.test(key)) {
      var letter = key.toUpperCase();
      var q2 = currentQuestion();
      if (q2 && q2.options.some(function (o) { return o.k === letter; })) pick(letter);
    }
  });

  // 先从服务器同步最新记录（失败则用本地缓存），再按网址渲染
  // 这样直接打开某一题的链接时，显示的也是最新的答题记录
  window.addEventListener('hashchange', applyRoute);
  window.addEventListener('popstate', applyRoute);

  Promise.all([loadBanks(), syncFromServer()]).then(function () {
    state.excluded = loadExcluded();
    applyRoute();
  });
})();
