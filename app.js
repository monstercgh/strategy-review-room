(function () {
  'use strict';

  const themes = window.HISTORY_THEMES || {};
  const cases = window.HISTORY_CASES || [];
  const modelDefs = window.HISTORY_MODEL_DEFS || {};

  const colorSet = ['#236356', '#b25b33', '#5c6094'];
  const elem = id => document.getElementById(id);
  const html = value => String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
  const formatValue = value => Number.isFinite(value)
    ? value.toLocaleString('zh-CN', { maximumFractionDigits: 4 })
    : '—';
  const compactLen = text => String(text || '').replace(/\s+/g, '').length;

  const storageKey = 'macro-replay-v2';
  function loadState(key) {
    try {
      const data = JSON.parse(localStorage.getItem(key));
      if (data && typeof data === 'object' && !Array.isArray(data)) return data;
    } catch {}
    return {};
  }

  const oldNotes = loadState('macro-detective-desk-v1').notes || {};
  const state = loadState(storageKey);
  state.journal = Array.isArray(state.journal) ? state.journal : [];
  state.sessions = (state.sessions && typeof state.sessions === 'object') ? state.sessions : {};
  if (typeof state.blind !== 'boolean') state.blind = true;

  let active = cases.find(c => c.id === state.active) || cases[0];
  let reading = state.reading === true;
  let index = 0;

  function current(item = active) {
    return (state.sessions[item.id] ||= { entries: [], draft: {}, page: 0, blindInspect: false });
  }

  function isSealedComplete(item = active) {
    const sess = state.sessions[item.id];
    return Boolean(sess && Array.isArray(sess.entries) && sess.entries.length === item.stages.length);
  }

  function isMasked(item = active) {
    if (!state.blind) return false;
    if (!isSealedComplete(item)) return true;
    return Boolean(current(item).blindInspect);
  }

  if (isMasked(active) && reading) {
    reading = false;
  }

  function caseBlindLabel(item) {
    const idx = cases.findIndex(c => c.id === item.id);
    return '盲测 #' + String((idx >= 0 ? idx : 0) + 1).padStart(2, '0');
  }

  function getView(item = active) {
    const masked = isMasked(item);
    const theme = themes[item.id];
    const b = item.blind || {};
    const blindChart = b.chart || {};
    const realChart = item.chart;
    const chart = masked
      ? {
          ...realChart,
          ...blindChart,
          points: realChart.points.map((p, i) => ({
            ...p,
            t: Array.isArray(blindChart.pointLabels) && blindChart.pointLabels[i] != null
              ? blindChart.pointLabels[i]
              : p.t
          }))
        }
      : realChart;

    const stages = masked && Array.isArray(b.stages)
      ? item.stages.map((realStage, i) => ({ ...realStage, ...(b.stages[i] || {}) }))
      : item.stages;

    return {
      masked,
      label: masked ? caseBlindLabel(item) : item.year + ' ' + theme.name,
      market: masked && b.market ? b.market : item.market,
      title: masked && b.title ? b.title : item.title,
      strategy: masked && b.strategy ? b.strategy : item.strategy,
      intro: masked && b.intro ? b.intro : item.intro,
      role: masked && b.role ? b.role : item.role,
      chart,
      stages,
      trigger: masked && theme.blindTrigger ? theme.blindTrigger : theme.trigger,
      chips: masked && Array.isArray(theme.blindChips) ? theme.blindChips : (theme.chips || [])
    };
  }

  function save() {
    state.active = active.id;
    state.reading = reading;
    current().page = index;
    elem('bookCount').textContent = state.journal.length;
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      elem('bookCount').textContent = '仅本页';
    }
  }

  function announce(msg) {
    const live = elem('live');
    if (live) live.textContent = msg;
  }

  /* Chart */
  const plotCanvas = document.createElement('canvas');
  plotCanvas.tabIndex = 0;
  plotCanvas.setAttribute('role', 'img');
  plotCanvas.setAttribute('aria-label', '历史观测图。用左右方向键或手指左右滑动查看各点，也可切换数据表。');
  const readout = document.createElement('div');
  readout.className = 'readout';
  readout.setAttribute('aria-live', 'polite');
  elem('plot').append(plotCanvas, readout);

  let displayed = null;
  let pointPositions = [];
  let cursor = 0;

  function showChart(chart, stage) {
    const points = chart.points.filter(point => point.s <= stage);
    displayed = { ...chart, points };
    cursor = Math.max(0, points.length - 1);
    elem('chartTitle').textContent = chart.title;
    elem('legend').innerHTML = chart.series.map((name, i) =>
      '<span><i class="swatch" style="--c:' + colorSet[i] + '"></i>' + html(name) + '</span>'
    ).join('') + '<span>单位 · ' + html(chart.unit) + '</span>';
    elem('chartNote').textContent = chart.note;
    const headings = chart.series.map(s => '<th scope="col">' + html(s) + '</th>').join('');
    const rows = points.map(p => '<tr><td>' + html(p.t) + '</td>' +
      p.v.map(v => '<td>' + formatValue(v) + '</td>').join('') + '</tr>').join('');
    elem('table').innerHTML = '<table><thead><tr><th scope="col">时点</th>' + headings +
      '</tr></thead><tbody>' + rows + '</tbody></table>';
    drawHistory();
  }

  function changeDisplay(table) {
    elem('table').hidden = !table;
    elem('plot').hidden = table;
    elem('plotBtn').setAttribute('aria-pressed', String(!table));
    elem('tableBtn').setAttribute('aria-pressed', String(table));
    if (!table) drawHistory();
  }

  function scaleBounds(data, bars) {
    const minimum = Math.min(...data);
    const maximum = Math.max(...data);
    const low = bars ? Math.min(minimum, 0) : minimum;
    const high = bars ? Math.max(maximum, 0) : maximum;
    const raw = (high - low || Math.abs(high) || 1) / 4;
    const exp = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map(m => m * exp).find(n => n >= raw) || raw;
    const bottom = Math.floor(low / step) * step;
    const top = Math.ceil(high / step) * step;
    return { bottom, top: top === bottom ? top + step : top, step };
  }

  function drawHistory() {
    const w = plotCanvas.clientWidth;
    const h = plotCanvas.clientHeight;
    if (!displayed || !w || !h || !displayed.points.length) return;
    const { points, series, mode, unit } = displayed;
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    plotCanvas.width = w * ratio;
    plotCanvas.height = h * ratio;
    const ctx = plotCanvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.font = '12px "Microsoft YaHei UI", system-ui, sans-serif';
    const bars = mode === 'bar';
    const values = points.flatMap(p => p.v).filter(Number.isFinite);
    if (!values.length) {
      readout.textContent = '本时点暂无已公布的观测值。';
      return;
    }
    const { bottom, top, step } = scaleBounds(values, bars);
    const left = Math.max(37, ...[top, bottom].map(v => ctx.measureText(formatValue(v)).width + 11));
    const right = w - 18;
    const y = v => 19 + (top - v) / (top - bottom) * (h - 59);
    const col = (right - left) / (bars ? points.length : Math.max(1, points.length - 1));
    pointPositions = points.map((p, i) =>
      points.length === 1 ? (right + left) / 2 : left + (bars ? i + 0.5 : i) * col
    );

    ctx.textAlign = 'right';
    for (let i = 0; i <= Math.round((top - bottom) / step); i++) {
      const n = Number((bottom + i * step).toFixed(6));
      ctx.strokeStyle = n === 0 ? '#86998f' : '#d6dfd5';
      ctx.fillStyle = '#5d7069';
      ctx.beginPath();
      ctx.moveTo(left, y(n));
      ctx.lineTo(right, y(n));
      ctx.stroke();
      ctx.fillText(formatValue(n), left - 8, y(n) + 4);
    }

    ctx.textAlign = 'center';
    const axis = points.map((p, i) => {
      const label = p.t.replaceAll(' ', '');
      const width = ctx.measureText(label).width;
      return { label, width, x: Math.max(width / 2 + 1, Math.min(w - width / 2 - 1, pointPositions[i])) };
    });
    let previous = -Infinity;
    const finalLeft = axis.at(-1).x - axis.at(-1).width / 2;
    axis.forEach(({ label, width, x }, i) => {
      if (i !== points.length - 1 && (x - width / 2 < previous + 9 || x + width / 2 > finalLeft - 8)) return;
      ctx.fillStyle = '#52645f';
      ctx.fillText(label, x, h - 13);
      previous = x + width / 2;
    });

    ctx.beginPath();
    ctx.setLineDash([3, 4]);
    ctx.moveTo(pointPositions[cursor], 12);
    ctx.lineTo(pointPositions[cursor], h - 39);
    ctx.strokeStyle = '#8a9d92';
    ctx.stroke();
    ctx.setLineDash([]);

    series.forEach((_, j) => {
      const color = colorSet[j];
      ctx.fillStyle = ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      if (bars) {
        const bw = Math.min(col * 0.62 / series.length, 72);
        points.forEach((point, i) => {
          if (!Number.isFinite(point.v[j])) return;
          const x = pointPositions[i] + (j - series.length / 2) * bw;
          const py = y(point.v[j]);
          ctx.globalAlpha = cursor === i ? 1 : 0.78;
          ctx.fillRect(x, Math.min(py, y(0)), bw - 1, Math.abs(py - y(0)));
          ctx.globalAlpha = 1;
          if (bw > 39) ctx.fillText(formatValue(point.v[j]), x + bw / 2, py + (point.v[j] < 0 ? 15 : -6));
        });
        return;
      }
      ctx.beginPath();
      let linked = false;
      points.forEach((point, i) => {
        const v = point.v[j];
        if (Number.isFinite(v)) {
          if (linked) ctx.lineTo(pointPositions[i], y(v));
          else ctx.moveTo(pointPositions[i], y(v));
        }
        linked = Number.isFinite(v);
      });
      ctx.stroke();
      points.forEach((point, i) => {
        if (!Number.isFinite(point.v[j])) return;
        ctx.beginPath();
        ctx.arc(pointPositions[i], y(point.v[j]), i === cursor ? 5 : 3.2, 0, 2 * Math.PI);
        ctx.fill();
      });
    });

    const currentPoint = points[cursor];
    readout.textContent = currentPoint.t + '  ·  ' + series.map((name, j) =>
      name + ' ' + (currentPoint.v[j] == null ? '缺报价' : formatValue(currentPoint.v[j]) + ' ' + unit)
    ).join('  /  ');
  }

  function scrubAtClientX(clientX) {
    if (!pointPositions.length || !Number.isFinite(clientX)) return;
    const x = clientX - plotCanvas.getBoundingClientRect().left;
    const nearest = pointPositions.reduce(
      (best, p, j) => Math.abs(p - x) < Math.abs(pointPositions[best] - x) ? j : best,
      0
    );
    if (cursor !== nearest) {
      cursor = nearest;
      drawHistory();
    }
  }

  plotCanvas.addEventListener('pointermove', e => scrubAtClientX(e.clientX));
  plotCanvas.addEventListener('pointerdown', e => scrubAtClientX(e.clientX));
  plotCanvas.addEventListener('touchstart', e => {
    if (e.touches && e.touches[0]) scrubAtClientX(e.touches[0].clientX);
  }, { passive: true });
  plotCanvas.addEventListener('touchmove', e => {
    if (e.touches && e.touches[0]) scrubAtClientX(e.touches[0].clientX);
  }, { passive: true });
  plotCanvas.addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    cursor = Math.min(pointPositions.length - 1, Math.max(0, cursor + (e.key === 'ArrowLeft' ? -1 : 1)));
    drawHistory();
  });
  elem('plotBtn').onclick = () => changeDisplay(false);
  elem('tableBtn').onclick = () => changeDisplay(true);
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(drawHistory).observe(plotCanvas);
  }

  /* Scenario calculator */
  const modelCache = {};
  function drawModel(item, stage, completed, masked) {
    const panel = elem('model');
    const base = modelDefs[item.id];
    if (!base) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    const b = masked && base.blind ? base.blind : {};
    const title = b.title || base.title;
    const desc = b.desc || base.desc;
    const calcFn = b.calculate || base.calculate;
    let note = b.note || base.note;
    const fields = base.fields.map((f, i) => [
      Array.isArray(b.fields) && b.fields[i] ? b.fields[i] : f[0],
      f[1], f[2], f[3]
    ]);

    const key = item.id + '-' + stage + '-' + completed + '-' + (masked ? 'b' : 'r');
    const values = modelCache[key] ? [...modelCache[key]] : fields.map(f => f[1]);
    if (!modelCache[key] && item.id === 'wti' && stage > 0) {
      values[1] = stage === 1 ? 58.06 : 1.56;
    }
    if (!modelCache[key] && item.id === 'erm' && completed && !masked) {
      values[1] = 2.61;
      values[4] = 2;
    }

    const inputs = fields.map(([label, , min, max], i) =>
      '<label>' + html(label) + '<input type="number" required step="any" min="' + min + '" max="' + max +
      '" value="' + html(values[i]) + '"></label>'
    ).join('');

    panel.innerHTML = '<summary>策略测算　' + html(title) + '</summary>' +
      '<div class="model-body"><p class="model-desc">' + html(desc) + '</p>' +
      '<div class="model-fields">' + inputs + '</div>' +
      '<div class="model-result" role="status"></div>' +
      '<p class="fine"></p>' +
      '<button class="plain reset-model" type="button">还原本时点参数</button></div>';

    if (item.id === 'wti' && stage > 0) {
      note = masked
        ? note.replace('其余均为假设', '平仓默认取第 ' + (stage === 1 ? '6' : '7') + ' 日结算价差，成本为假设')
        : note.replace('其余均为假设', '平仓默认取 4 月 ' + (stage === 1 ? '20' : '21') + ' 日结算价差，成本为假设');
    }
    if (item.id === 'erm' && completed && !masked) {
      note = note.replace('其余为情景假设', '期末默认取 9 月 18 日收盘价，利率为假设');
    }
    panel.querySelector('.fine').textContent = note;

    const controls = [...panel.querySelectorAll('input')];
    function calculate() {
      const result = panel.querySelector('.model-result');
      const bad = controls.find(input => !input.validity.valid);
      if (bad) {
        result.textContent = '请检查“' + bad.parentElement.textContent + '”的数值范围（' + bad.min + ' 至 ' + bad.max + '）。';
        return;
      }
      const parameters = controls.map(input => input.valueAsNumber);
      modelCache[key] = parameters;
      result.textContent = calcFn(parameters);
    }

    controls.forEach(input => input.addEventListener('input', calculate));
    panel.querySelector('.reset-model').onclick = () => {
      delete modelCache[key];
      drawModel(item, stage, completed, masked);
    };
    calculate();
  }

  /* Sources & Journal helpers */
  function sourcesHtml(indices) {
    return indices.map(i => {
      const ref = active.sources[i];
      if (!ref) return '';
      return '<p class="source-line"><a target="_blank" rel="noopener noreferrer" href="' +
        html(ref.url) + '">' + html(ref.name) + '</a> <span>' + html(ref.detail) + '</span></p>';
    }).join('');
  }

  function entryView(entry, forceUnmasked = false) {
    const entryItem = entry.caseId ? cases.find(c => c.id === entry.caseId) : null;
    const hideIdentity = !forceUnmasked && state.blind && entryItem && !isSealedComplete(entryItem);
    const titleText = hideIdentity ? (entry.blindLabel || caseBlindLabel(entryItem)) : entry.title;
    const dateText = hideIdentity ? (entry.blindDate || '盲测时点') : entry.date;
    return '<div class="book-entry"><h3>' + html(titleText) + ' · ' + html(dateText) + '</h3>' +
      '<p><strong>' + html(entry.action) + '</strong></p>' +
      (entry.reason ? '<p>判断依据　' + html(entry.reason) + '</p>' : '') +
      (entry.stop ? '<p>改判条件与动作　' + html(entry.stop) + '</p>' : '') +
      (entry.cost ? '<p class="fine">这项选择的代价　' + html(entry.cost) + '</p>' : '') +
      '</div>';
  }

  function dialog(title, body) {
    elem('modalTitle').textContent = title;
    elem('modalBody').innerHTML = body;
    elem('dialog').showModal();
    elem('dialog').scrollTop = 0;
  }

  function openBook() {
    const legacy = ['copper', 'oil'].filter(id => oldNotes[id]).map(id =>
      '<div class="book-entry"><h3>旧版笔记 · ' + (id === 'copper' ? '铜' : '原油') +
      '</h3><p>' + html(oldNotes[id]) + '</p></div>'
    ).join('');
    const records = [...state.journal].reverse().map(e => entryView(e, false)).join('');
    dialog('我的底稿', (records + legacy) || '<p class="dialogcopy">在逐时点推演里封存判断后，可以在这里对照每一次决定。底稿保存在当前浏览器。</p>');
  }

  /* Timeline */
  function showTimeline(view) {
    const reached = current().entries.length;
    elem('timeline').innerHTML = view.stages.map((step, i) => {
      const locked = !reading && i > reached;
      const here = i === index && !reading;
      return '<button type="button" data-index="' + i + '" ' + (locked ? 'disabled' : '') +
        (here ? ' aria-current="step"' : '') + '><small>' + (i + 1) + ' / ' + view.stages.length + '</small><b>' +
        (locked ? '待推进' : html(step.name)) + '</b></button>';
    }).join('');
  }

  /* Decision panel with forced falsification threshold + quick chips */
  function showDecision(view) {
    const realStage = active.stages[index];
    const viewStage = view.stages[index];
    const session = current();
    const saved = session.entries[index];
    const draft = session.draft || (session.draft = {});
    const panel = elem('decision');
    const last = index === active.stages.length - 1;
    const head = '<div class="kicker"><i></i><span>' + (saved ? '当时的判断' : '投委会底稿') +
      '</span></div><h2 id="decisionTitle">' + html(viewStage.question) + '</h2>';

    if (saved) {
      panel.innerHTML = head + entryView(saved, !view.masked) + (last ? '' :
        '<button type="button" class="primary" id="forward">查看下一时点</button>');
      if (!last) elem('forward').onclick = () => gotoStage(index + 1);
      return;
    }

    const choices = viewStage.options.map((o, i) =>
      '<button type="button" class="opt" data-choice="' + i +
      '" aria-pressed="' + (draft.choice === i) + '">' + html(o.label) + '</button>'
    ).join('');

    const chipsHtml = (view.chips || []).map((text, i) =>
      '<button type="button" class="chip" data-chip="' + i + '">+ ' + html(text) + '</button>'
    ).join('');

    panel.innerHTML = head +
      '<div class="options">' + choices + '</div>' +
      '<p class="choice-feedback" id="cost" hidden></p>' +
      '<label class="form-label">我的判断或替代方案' +
      '<textarea id="reason" rows="2" maxlength="2400" placeholder="哪一部分已被定价？我和市场的分歧在哪里？"></textarea></label>' +
      '<div class="form-label">' +
      '<div class="label-row"><span>什么证据会让我改判？到时采取什么动作？（必填 · 至少 6 字）</span>' +
      '<span class="char-count" id="stopCount">0 / 6 字</span></div>' +
      '<div class="chips" aria-label="快速启发短语">' + chipsHtml + '</div>' +
      '<textarea id="stop" rows="2" maxlength="2400" placeholder="' + html(view.trigger) + '"></textarea></div>' +
      '<div class="actions">' +
      '<button type="button" class="primary" id="seal">' + (last ? '封存判断，打开复盘' : '封存判断，推进时间') + '</button>' +
      '<button type="button" class="plain" id="skip">仅看下一段史实（跳过）</button>' +
      '</div>' +
      '<p class="seal-hint" id="sealHint" role="status"></p>' +
      '<p class="fine">需先选定方案（或填写自拟方案），并写下至少 6 字的改判/证伪条件才可封存推进。推演选项不改变史实。</p>';

    elem('reason').value = draft.reason || '';
    elem('stop').value = draft.stop || '';

    function updateDraft() {
      const choice = viewStage.options[draft.choice];
      draft.reason = elem('reason').value;
      draft.stop = elem('stop').value;
      elem('cost').hidden = !choice;
      elem('cost').textContent = choice?.tradeoff || '';

      const hasAction = Boolean(choice) || compactLen(draft.reason) > 0;
      const stopLen = compactLen(draft.stop);
      const canSeal = hasAction && stopLen >= 6;

      elem('seal').disabled = !canSeal;
      const counter = elem('stopCount');
      counter.textContent = stopLen + ' / 6 字' + (stopLen >= 6 ? ' ✓' : '');
      counter.classList.toggle('ready', stopLen >= 6);

      const hint = elem('sealHint');
      if (canSeal) {
        hint.hidden = true;
        hint.textContent = '';
      } else {
        hint.hidden = false;
        if (!hasAction && stopLen < 6) {
          hint.textContent = '还差两步：请选择一个方案（或填写自拟方案），并写下至少 6 字的改判/证伪条件才可推进。';
        } else if (!hasAction) {
          hint.textContent = '还差一步：请先选择一个预设方案，或在上方写下自拟方案。';
        } else {
          hint.textContent = '还差一步：写下至少 6 字的改判/证伪条件才可推进（还差 ' + (6 - stopLen) + ' 字）。';
        }
      }
      save();
    }

    panel.querySelectorAll('.opt').forEach(btn => {
      btn.onclick = () => {
        const value = Number(btn.dataset.choice);
        draft.choice = value === draft.choice ? null : value;
        panel.querySelectorAll('.opt').forEach(b =>
          b.setAttribute('aria-pressed', String(Number(b.dataset.choice) === draft.choice))
        );
        updateDraft();
      };
    });

    panel.querySelectorAll('.chip').forEach(btn => {
      btn.onclick = () => {
        const phrase = view.chips[Number(btn.dataset.chip)] || '';
        const box = elem('stop');
        const cur = box.value.trim();
        box.value = cur ? (/[。；;，,]$/.test(cur) ? cur + ' ' + phrase : cur + '；' + phrase) : phrase;
        updateDraft();
        box.focus();
      };
    });

    elem('reason').oninput = elem('stop').oninput = updateDraft;

    elem('seal').onclick = () => {
      const choice = viewStage.options[draft.choice];
      const theme = themes[active.id];
      const entry = {
        caseId: active.id,
        title: theme.name,
        blindLabel: caseBlindLabel(active),
        stageIndex: index,
        stageName: realStage.name,
        date: realStage.date,
        blindDate: viewStage.date,
        action: choice?.label || '自拟方案',
        cost: choice?.tradeoff || '',
        reason: draft.reason.trim(),
        stop: draft.stop.trim(),
        blind: Boolean(state.blind),
        sealedAt: new Date().toISOString()
      };
      session.entries.push(entry);
      state.journal.push(entry);
      session.draft = {};
      if (last) session.blindInspect = false;
      gotoStage(last ? index : index + 1, last);
    };

    elem('skip').onclick = () => {
      const theme = themes[active.id];
      session.entries.push({
        caseId: active.id,
        title: theme.name,
        blindLabel: caseBlindLabel(active),
        stageIndex: index,
        stageName: realStage.name,
        date: realStage.date,
        blindDate: viewStage.date,
        action: '本时点仅阅史实（未计入盲测）',
        skipped: true,
        blind: Boolean(state.blind)
      });
      session.draft = {};
      if (last) session.blindInspect = false;
      gotoStage(last ? index : index + 1, last);
    };

    updateDraft();
  }

  /* AI Four-Dimension Error Attribution Review Pack */
  function buildReviewPack(item) {
    const theme = themes[item.id];
    const entries = current(item).entries || [];
    const sealedCount = entries.filter(e => !e.skipped).length;
    const blindCompleted = entries.length === item.stages.length && entries.every(e => e.blind && !e.skipped);
    const blindStatus = blindCompleted
      ? '是（3 个时点全流程匿名盲测封存）'
      : (entries.some(e => e.blind) && sealedCount > 0
          ? '部分盲测（含 ' + (entries.length - sealedCount) + ' 个跳过时点）'
          : (entries.length ? '否（明牌推演 / 含跳过）' : '未封存个人推演（通读历史模式）'));

    const stageLines = item.stages.map((st, i) => {
      const e = entries[i];
      if (!e) {
        return '### 时点 ' + (i + 1) + '：' + st.date + ' · ' + st.name + '\n- 状态：未填报';
      }
      return '### 时点 ' + (i + 1) + '：' + st.date + ' · ' + st.name + '\n' +
        '- 市场已知信息摘要：' + st.known + '\n' +
        '- 核心矛盾：' + st.tension + '\n' +
        '- 我的决策选项：' + e.action + (e.blind ? '（当时为盲测环境）' : '') + '\n' +
        (e.cost ? '- 选项对应代价：' + e.cost + '\n' : '') +
        '- 我的判断依据：' + (e.reason || '（未填写）') + '\n' +
        '- 我设定的改判/证伪条件：' + (e.stop || '（未填写）');
    }).join('\n\n');

    const chartHeader = '| 时点 | ' + item.chart.series.join(' | ') + ' |';
    const chartSep = '| --- | ' + item.chart.series.map(() => '---:').join(' | ') + ' |';
    const chartRows = item.chart.points.map(p =>
      '| ' + p.t + ' | ' + p.v.map(v => formatValue(v)).join(' | ') + ' |'
    ).join('\n');

    return [
      '# 策略复盘室 · AI 四维错因审计包',
      '',
      '- **案例原型**：' + item.year + ' · ' + theme.name + '（' + item.title + '）',
      '- **市场与工具**：' + item.market,
      '- **策略类别**：' + item.strategy,
      '- **是否匿名盲测完成**：' + blindStatus,
      '- **导出时间**：' + new Date().toLocaleString('zh-CN'),
      '',
      '---',
      '',
      '## 一、我的逐时点推演底稿',
      '',
      stageLines,
      '',
      '---',
      '',
      '## 二、关键观测数据表（' + item.chart.title + '，单位：' + item.chart.unit + '）',
      '',
      chartHeader,
      chartSep,
      chartRows,
      '',
      '> 数据口径：' + item.chart.note,
      '',
      '---',
      '',
      '## 三、真实历史收场与定价机制对照',
      '',
      '- **历史上怎样收场**：' + item.review.actual,
      '- **市场先算进了什么**：' + item.review.priced,
      '- **把两条路径的账算开**：' + theme.account,
      '- **什么会推翻这套解释**：' + theme.check,
      '',
      '---',
      '',
      '## 四、Astra 四维错因复盘 AI 审计提示词（请直接复制整份文档交给 AI）',
      '',
      '你现在是一位严格、不留情面的机构宏观交易风控总监。请基于以上我在真实历史窗口中封存的 3 份逐时点判断底稿，严格按照 **Astra 错因四分法** 对我的决策质量进行逐点审计，不要给笼统鼓励，直接指出思维盲区与可执行改进：',
      '',
      '1. **信息不足（Information Gap）**：在当时那个时间点，有哪些关键制约信息（如隐性杠杆、交割规则、追保期限、机构内部仓位）在公开市场尚未披露？又有哪些是当时其实已经公开、但我本可核查却漏看的前瞻信号？',
      '2. **机制理解错误（Mechanism Misreading）**：我在判断依据或行动选择中，是否混淆了「基本面估值」与「流动性折价／交割摩擦／抵押品螺旋／央行最后做市商边界」之间的因果链条？',
      '3. **概率判断错误（Probability Miscalibration）**：我是否高估了常规均值回归或政策托底的稳定性，低估了极端尾部路径（如隔夜断档、跨月挤兑、净值击穿）的发生概率与持续时间？',
      '4. **执行与路径约束问题（Execution & Path Constraints）**：即便我对终局方向判断正确，我的方案是否忽略了中间路径上的现金流缺口、外部资金调拨时滞、盘口滑点或对手方提前强平权限？',
      '5. **必检专项 · 改判条件的事前可观测性检验**：逐条审查我在 3 个时点写下的「改判/证伪条件」——它们是否具备**事前可观测性（Ex-ante Observability）**、触发阈值是否明确、动作指令是否可在当日执行？还是只写了“等局势恶化”“看市场企稳”之类无法落地的空话？请帮我把不合格的改判条件改写成可直接挂单或触发风控指令的硬标准。'
    ].join('\n');
  }

  async function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {}
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {}
    ta.remove();
    return ok;
  }

  function showReview() {
    const theme = themes[active.id];
    const review = active.review;
    const sess = current();
    const entries = sess.entries;
    const sealedComplete = isSealedComplete(active);
    const hasBlind = entries.some(e => e.blind);

    const revealHtml = sealedComplete
      ? '<div class="reveal-banner">' +
        '<span>🎯 <strong>' + (hasBlind ? '盲测揭牌' : '推演完成') + '：本案原型为「' +
        html(active.year + ' ' + theme.name) + '」</strong>（可切换核对真实史实与盲测底稿）</span>' +
        '<button type="button" class="reveal-switch" id="toggleBlindInspect">' +
        (sess.blindInspect ? '切回真实史实' : '查看原盲测题面') +
        '</button></div>'
      : '';

    const sections = [
      ['历史上怎样收场', review.actual],
      ['市场先算进了什么', review.priced],
      ['把两条路径的账算开', theme.account],
      ['什么会推翻这套解释', theme.check],
      ['公开材料能证明到哪一步', review.limits],
      ['换一个市场再用', review.transfer]
    ];

    elem('review').innerHTML = revealHtml +
      '<div class="kicker"><i></i><span>事后复盘</span></div>' +
      '<h2 tabindex="-1" id="reviewHeading">' + html(theme.prompt) + '</h2>' +
      '<div class="review-grid">' +
      sections.map(([name, body]) => '<section><h3>' + html(name) + '</h3><p>' + html(body) + '</p></section>').join('') +
      '</div>' +
      (entries.length ? '<details class="sources"><summary>对照本轮底稿</summary>' + entries.map(e => entryView(e, true)).join('') + '</details>' : '') +
      '<section class="export-box">' +
      '<h3>AI 四维错因复盘包（Astra 审计模板）</h3>' +
      '<p>导出本案 3 个时点底稿、真实观测数据与四维错因审计提示词（信息不足／机制误判／概率校准／路径约束 + 改判条件可观测性检验）。</p>' +
      '<div class="export-actions">' +
      '<button type="button" class="secondary" id="previewPackBtn">👁️ 预览复盘包</button>' +
      '<button type="button" class="primary" id="copyPackBtn">📋 一键复制 AI 错因审计包</button>' +
      '<button type="button" class="secondary" id="downloadPackBtn">⬇️ 导出 Markdown</button>' +
      '</div>' +
      '<pre class="preview-pack" id="previewPackBox" hidden></pre>' +
      '</section>' +
      '<details class="sources" open><summary>原始材料与定位</summary>' +
      sourcesHtml(active.sources.map((_, i) => i)) + '</details>' +
      '<div class="actions"><button type="button" id="nextCase" class="primary">下一案例 · ' +
      html((() => {
        const nextItem = cases[(cases.indexOf(active) + 1) % cases.length];
        return state.blind && !isSealedComplete(nextItem) ? caseBlindLabel(nextItem) : themes[nextItem.id].name;
      })()) +
      '</button><button type="button" id="restart" class="secondary">从头推演，保留已封存底稿</button></div>';

    const toggleInspectBtn = elem('toggleBlindInspect');
    if (toggleInspectBtn) {
      toggleInspectBtn.onclick = () => {
        sess.blindInspect = !sess.blindInspect;
        render();
      };
    }

    const packText = buildReviewPack(active);
    elem('previewPackBtn').onclick = () => {
      const box = elem('previewPackBox');
      const willShow = box.hidden;
      if (willShow) box.textContent = packText;
      box.hidden = !willShow;
      elem('previewPackBtn').textContent = willShow ? '🙈 收起预览' : '👁️ 预览复盘包';
    };

    elem('copyPackBtn').onclick = async () => {
      const btn = elem('copyPackBtn');
      const ok = await copyText(packText);
      btn.textContent = ok ? '✅ 已复制到剪贴板' : '⚠️ 复制失败，请点击预览手动全选';
      announce(ok ? '已复制 AI 四维错因审计包' : '复制失败');
      setTimeout(() => {
        if (elem('copyPackBtn') === btn) btn.textContent = '📋 一键复制 AI 错因审计包';
      }, 2200);
    };

    elem('downloadPackBtn').onclick = () => {
      const blob = new Blob([packText], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const day = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = active.id + '-review-' + day + '.md';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    elem('restart').onclick = () => {
      reading = false;
      state.sessions[active.id] = { entries: [], draft: {}, page: 0, blindInspect: false };
      switchCase(active);
    };
    elem('nextCase').onclick = () => switchCase(cases[(cases.indexOf(active) + 1) % cases.length]);
  }

  function showReader() {
    elem('reader').innerHTML = '<div class="kicker"><i></i><span>完整时间线</span></div>' +
      active.stages.map((s, i) => '<section class="chapter" id="chapter' + i +
        '"><h3>' + html(s.date) + ' · ' + html(s.name) + '</h3><p>' + html(s.known) +
        '</p><p>' + html(s.tension) + '</p><details class="sources"><summary>当时有哪些选择？</summary>' +
        s.options.map(o => '<p><strong>' + html(o.label) + '</strong>　' + html(o.tradeoff) + '</p>').join('') +
        '</details></section>').join('');
  }

  function render() {
    const theme = themes[active.id];
    const view = getView(active);
    const stage = view.stages[index];
    const sealedComplete = isSealedComplete(active);
    const showRev = reading || (sealedComplete && index === active.stages.length - 1);

    /* Top blind toggle */
    const blindBtn = elem('blindToggle');
    blindBtn.setAttribute('aria-pressed', String(state.blind));
    blindBtn.querySelector('.blind-label').textContent = state.blind ? '盲测中' : '明牌';

    /* Catalog tabs */
    elem('catalog').innerHTML = cases.map((c, idx) => {
      const hideTab = state.blind && !isSealedComplete(c);
      const yearLabel = hideTab ? '#' + String(idx + 1).padStart(2, '0') : c.year;
      const nameLabel = hideTab ? '盲测 #' + String(idx + 1).padStart(2, '0') : themes[c.id].name;
      return '<button type="button" class="case-tab" data-case="' + c.id +
        '" aria-pressed="' + (active.id === c.id) + '"><span class="year">' + html(yearLabel) +
        '</span><b>' + html(nameLabel) + '</b></button>';
    }).join('');

    elem('strategy').textContent = view.strategy;
    elem('market').textContent = view.market;
    elem('title').textContent = view.title;
    elem('intro').textContent = view.intro;
    elem('role').textContent = view.role;

    document.title = (view.masked ? caseBlindLabel(active) : theme.name) + ' · 策略复盘室';

    const readBtn = elem('mode').querySelector('[data-mode="read"]');
    const replayBtn = elem('mode').querySelector('[data-mode="replay"]');
    replayBtn.setAttribute('aria-pressed', String(!reading));
    readBtn.setAttribute('aria-pressed', String(reading));
    const readLocked = state.blind && !sealedComplete;
    readBtn.classList.toggle('is-locked', readLocked);
    readBtn.title = readLocked ? '盲测进行中，封存第 3 时点或关闭盲测开关后可通读历史' : '';

    showTimeline(view);

    elem('asOf').textContent = reading ? active.year + ' · 策略框架' : stage.date;
    elem('stageTitle').textContent = reading ? theme.prompt : stage.name;
    elem('known').textContent = reading ? theme.check : stage.known;
    elem('tension').textContent = reading ? theme.watch : stage.tension;

    const sourcesWrap = elem('stageSourcesWrap');
    let lockBox = document.querySelector('.brief .sources-locked');
    if (view.masked && !reading) {
      sourcesWrap.hidden = true;
      if (!lockBox) {
        lockBox = document.createElement('p');
        lockBox.className = 'sources-locked';
        sourcesWrap.after(lockBox);
      }
      lockBox.hidden = false;
      lockBox.textContent = '🔒 盲测进行中，封存第 3 时点后自动揭牌真实史实与一手文献。';
    } else {
      sourcesWrap.hidden = false;
      sourcesWrap.open = false;
      if (lockBox) lockBox.hidden = true;
      elem('stageSources').innerHTML = sourcesHtml(reading ? active.sources.map((_, i) => i) : stage.sources);
    }

    elem('reader').hidden = !reading;
    elem('decision').hidden = reading;
    elem('review').hidden = !showRev;

    if (reading) {
      showReader();
    } else {
      elem('reader').replaceChildren();
      showDecision(view);
    }

    if (showRev) {
      showReview();
    } else {
      elem('review').replaceChildren();
    }

    showChart(view.chart, reading ? active.stages.length - 1 : index);
    drawModel(active, reading ? active.stages.length - 1 : index, showRev && !view.masked, view.masked);
    save();
  }

  function gotoStage(next, end = false) {
    index = next;
    render();
    const target = elem(end ? 'reviewHeading' : 'stageTitle');
    if (target) target.focus({ preventScroll: true });
    elem(end ? 'review' : 'timeline').scrollIntoView({ block: 'start' });
  }

  function switchCase(item) {
    active = item;
    index = current().page || 0;
    if (isMasked(active) && reading) reading = false;
    elem('model').open = false;
    render();
    window.scrollTo(0, 0);
  }

  elem('blindToggle').onclick = () => {
    state.blind = !state.blind;
    if (state.blind && !isSealedComplete(active)) {
      reading = false;
    }
    if (!state.blind) {
      current().blindInspect = false;
    }
    render();
    announce(state.blind ? '已开启匿名盲测模式' : '已切换为明牌历史模式');
  };

  elem('catalog').onclick = e => {
    const b = e.target.closest('[data-case]');
    if (b) {
      const target = cases.find(c => c.id === b.dataset.case);
      if (target) switchCase(target);
    }
  };

  elem('mode').onclick = e => {
    const b = e.target.closest('[data-mode]');
    if (!b) return;
    const wantRead = b.dataset.mode === 'read';
    if (wantRead && state.blind && !isSealedComplete(active)) {
      dialog('盲测模式已锁定「通读历史」',
        '<p class="dialogcopy">当前处于匿名盲测模式，开启「通读历史」会提前揭晓历史年份、机构名称与结局。<br><br>请先完成本案 3 个时点的推演（封存第 3 时点后自动揭牌），或点击顶部「盲测中」开关切换为明牌后再通读。</p>');
      return;
    }
    reading = wantRead;
    render();
  };

  elem('timeline').onclick = e => {
    const b = e.target.closest('[data-index]');
    if (!b || b.disabled) return;
    if (reading) elem('chapter' + b.dataset.index).scrollIntoView();
    else gotoStage(Number(b.dataset.index));
  };

  elem('bookBtn').onclick = openBook;
  elem('closeDialog').onclick = () => elem('dialog').close();
  elem('dialog').onclick = e => {
    if (e.target === elem('dialog')) elem('dialog').close();
  };
  elem('methodBtn').onclick = () => dialog('资料与推演口径',
    '<p class="dialogcopy">逐时点推演按当时参与者能够掌握的材料展开。英格兰银行、监管机构和审计报告中事后才公开的内容，用于重建当事人的视角。默认开启匿名盲测以防后视镜偏差。<br><br>在匿名盲测下，系统隐藏历史年份、机构名称与原始文献链接，并设置「至少 6 字的改判/证伪条件」硬门槛；封存第 3 时点后自动揭牌史实，并支持一键导出 AI 四维错因审计包。<br><br>底稿保存在当前浏览器 localStorage 中，下一次推演会保留已经封存的记录。</p>');

  index = current().page || 0;
  render();
})();
