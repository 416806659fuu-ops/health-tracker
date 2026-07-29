// ---- 历史趋势页（按月查看） ----
let historyMonth = todayKey().slice(0, 7); // 'YYYY-MM'
let dayDetailDate = null;      // 当前日详情页对应的日期
let dayDetailEditing = false;  // 只读 / 可编辑 两种模式
// 日详情页编辑模式里各餐待添加条目的分类，跟记录页的 pendingCategory 是同一个概念，
// 但记录页只管"今天"，这里要单独记一份，两边不共用。
const histPendingCategory = { breakfast: 'protein', lunch: 'protein', dinner: 'protein', snack: 'protein' };

function initHistory() {
  document.getElementById('month-prev').addEventListener('click', () => {
    historyMonth = shiftMonth(historyMonth, -1);
    renderHistory();
  });
  document.getElementById('month-next').addEventListener('click', () => {
    historyMonth = shiftMonth(historyMonth, 1);
    renderHistory();
  });
  document.getElementById('calendar-grid').addEventListener('click', (e) => {
    const cell = e.target.closest('.cal-day');
    if (!cell || !cell.dataset.date) return;
    openDayDetail(cell.dataset.date);
  });
  document.getElementById('day-detail-back').addEventListener('click', closeDayDetail);
  document.getElementById('day-detail-edit').addEventListener('click', () => {
    dayDetailEditing = !dayDetailEditing;
    if (!dayDetailEditing) refreshAfterDayEdit();
    renderDayDetail();
  });

  // 日详情页里"编辑模式"的控件（分类切换/加条目/删条目/消耗算式），外观跟记录页
  // 完全一样，但操作的是选中的历史日期而不是"今天"。记录页那一套是代理在
  // document.body 上按 .cat-toggle/.add-btn/.food-del 这些 class 匹配的，如果这里
  // 也用同样的 class 会被那边的全局代理误触（改到"今天"头上）。所以这里的可交互
  // 控件都用 hist- 前缀的独立 class，只在 #day-detail-body 范围内代理，互不干扰。
  const body = document.getElementById('day-detail-body');
  body.addEventListener('click', (e) => {
    const delBtn = e.target.closest('.hist-food-del');
    if (delBtn) {
      const day = ensureDay(dayDetailDate);
      day.meals[delBtn.dataset.meal] = day.meals[delBtn.dataset.meal].filter((it) => it.id !== delBtn.dataset.id);
      markDirty();
      renderDayDetailEdit();
      return;
    }
    const catBtn = e.target.closest('.hist-cat-toggle');
    if (catBtn) {
      const mealKey = catBtn.dataset.meal;
      const idx = CATEGORIES.findIndex((c) => c.key === histPendingCategory[mealKey]);
      histPendingCategory[mealKey] = CATEGORIES[(idx + 1) % CATEGORIES.length].key;
      updateHistCatToggle(mealKey);
      return;
    }
    const addBtn = e.target.closest('.hist-add-btn');
    if (addBtn) {
      addHistFoodItem(addBtn.dataset.meal);
      return;
    }
    if (e.target.closest('#day-detail-burn-confirm')) {
      commitHistBurn();
    }
  });
  body.addEventListener('input', (e) => {
    if (e.target.classList.contains('hist-cal-input')) {
      const mealKey = e.target.closest('.meal-card').dataset.meal;
      const preview = document.getElementById(`hist-cal-preview-${mealKey}`);
      const val = evalCalExpr(e.target.value);
      preview.textContent = val === null ? '' : `= ${fmt(val)} kcal`;
    }
    if (e.target.classList.contains('hist-protein-input')) {
      const mealKey = e.target.closest('.meal-card').dataset.meal;
      const preview = document.getElementById(`hist-protein-preview-${mealKey}`);
      const val = evalCalExpr(e.target.value);
      preview.textContent = val === null ? '' : `= ${fmt(val)}g`;
    }
    if (e.target.id === 'day-detail-burn') {
      const val = evalCalExpr(e.target.value);
      document.getElementById('day-detail-burn-preview').textContent = val === null ? '' : `= ${fmt(val)} kcal`;
    }
  });
  body.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (e.target.classList.contains('hist-cal-input') || e.target.classList.contains('hist-protein-input')) {
      e.preventDefault();
      addHistFoodItem(e.target.closest('.meal-card').dataset.meal);
    }
    if (e.target.id === 'day-detail-burn') {
      e.preventDefault();
      commitHistBurn();
    }
  });
}

// 点日历里的某一天，看那天吃了什么；未来的日子没有数据，不给编辑入口。
function openDayDetail(dateKey) {
  dayDetailDate = dateKey;
  dayDetailEditing = false;
  MEALS.forEach((m) => { histPendingCategory[m.key] = 'protein'; });
  const editBtn = document.getElementById('day-detail-edit');
  editBtn.style.display = dateKey > todayKey() ? 'none' : '';
  renderDayDetail();
  document.getElementById('day-detail').style.display = 'block';
}

function closeDayDetail() {
  document.getElementById('day-detail').style.display = 'none';
  refreshAfterDayEdit();
  dayDetailDate = null;
  dayDetailEditing = false;
}

// 退出编辑（切回只读，或直接关掉详情页）时，重新算一遍日历/KPI——编辑可能
// 改了那一天的赤字；如果改的正好是"今天"，记录页也要跟着刷新。
function refreshAfterDayEdit() {
  renderHistory();
  if (dayDetailDate === todayKey()) renderRecord();
}

function renderDayDetail() {
  document.getElementById('day-detail-title').textContent = dayDetailDate;
  document.getElementById('day-detail-edit').textContent = dayDetailEditing ? '完成' : '编辑';
  if (dayDetailEditing) {
    renderDayDetailEdit();
  } else {
    renderDayDetailView();
  }
}

// 只读视图：看那天吃了什么、消耗了多少、赤字多少。
function renderDayDetailView() {
  const day = getDay(dayDetailDate);
  const deficit = dayDeficit(day);
  const protein = dayProteinTotal(day);

  let html = `
    <div class="hero-card">
      <div class="hero-duo">
        <div class="hero-item">
          <div class="hero-value ${deficit >= 0 ? 'good' : 'critical'}">${fmt(deficit)}<span class="unit">kcal</span></div>
          <div class="hero-label">热量赤字</div>
        </div>
        <div class="hero-item">
          <div class="hero-value">${fmt(protein)}<span class="unit">g</span></div>
          <div class="hero-label">蛋白质摄入</div>
        </div>
      </div>
      <div class="hero-sub"><span>消耗（运动） <b>${fmt(Number(day.burn) || 0)}</b> kcal</span></div>
    </div>`;

  MEALS.forEach((m) => {
    const items = day.meals[m.key];
    const total = mealTotal(day, m.key);
    const rows = items
      .map((it) => {
        const info = categoryInfo(it.category);
        return `
        <div class="food-item readonly">
          <span class="cat-dot" style="background:${info.color}"></span>
          <span class="cat-label">${info.label}</span>
          <span class="food-cal">${fmt(it.cal)} kcal</span>
          <span class="food-protein">${fmt(Number(it.protein) || 0)}g蛋白</span>
        </div>`;
      })
      .join('') || `<p class="empty-note">没有记录</p>`;
    html += `
      <div class="meal-card readonly">
        <div class="meal-card-head">
          <span class="meal-name">${m.label}</span>
          <span class="meal-total">${fmt(total)} kcal</span>
        </div>
        <div class="food-list">${rows}</div>
      </div>`;
  });

  document.getElementById('day-detail-body').innerHTML = html;
}

// 可编辑视图：跟记录页的一餐卡片外观完全一样（分类切换+算式输入+加/删），
// 只是操作对象是选中的历史日期。
function renderDayDetailEdit() {
  const day = getDay(dayDetailDate);
  const deficit = dayDeficit(day);
  const protein = dayProteinTotal(day);

  let html = `
    <div class="hero-card">
      <div class="hero-duo">
        <div class="hero-item">
          <div class="hero-value ${deficit >= 0 ? 'good' : 'critical'}">${fmt(deficit)}<span class="unit">kcal</span></div>
          <div class="hero-label">热量赤字</div>
        </div>
        <div class="hero-item">
          <div class="hero-value">${fmt(protein)}<span class="unit">g</span></div>
          <div class="hero-label">蛋白质摄入</div>
        </div>
      </div>
    </div>

    <div class="burn-row">
      <label for="day-detail-burn">消耗（运动）</label>
      <div class="burn-input-group">
        <span class="burn-preview" id="day-detail-burn-preview"></span>
        <input type="text" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" id="day-detail-burn" value="${day.burn ?? ''}" placeholder="0 或算式，如 300+50">
        <button class="burn-confirm-btn" id="day-detail-burn-confirm" aria-label="确认">✓</button>
      </div>
    </div>`;

  MEALS.forEach((m) => {
    const items = day.meals[m.key];
    const total = mealTotal(day, m.key);
    const rows = items
      .map((it) => {
        const info = categoryInfo(it.category);
        return `
        <div class="food-item">
          <span class="cat-dot" style="background:${info.color}"></span>
          <span class="cat-label">${info.label}</span>
          <span class="food-cal">${fmt(it.cal)} kcal</span>
          <span class="food-protein">${fmt(Number(it.protein) || 0)}g蛋白</span>
          <button class="hist-food-del" data-meal="${m.key}" data-id="${it.id}" aria-label="删除">&times;</button>
        </div>`;
      })
      .join('') || `<p class="empty-note">没有记录</p>`;
    html += `
      <div class="meal-card" data-meal="${m.key}">
        <div class="meal-card-head">
          <span class="meal-name">${m.label}</span>
          <span class="meal-total">${fmt(total)} kcal</span>
        </div>
        <div class="food-list">${rows}</div>
        <div class="add-row">
          <button class="hist-cat-toggle" data-meal="${m.key}">● 蛋白质</button>
          <input class="hist-cal-input" type="text" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="卡路里，如 45*2.3">
          <input class="hist-protein-input" type="text" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="蛋白质g，如 20+5">
          <button class="hist-add-btn" data-meal="${m.key}">+</button>
        </div>
        <div class="preview-row">
          <span class="cal-preview" id="hist-cal-preview-${m.key}"></span>
          <span class="protein-preview" id="hist-protein-preview-${m.key}"></span>
        </div>
      </div>`;
  });

  document.getElementById('day-detail-body').innerHTML = html;
  MEALS.forEach((m) => updateHistCatToggle(m.key));
}

function updateHistCatToggle(mealKey) {
  const btn = document.querySelector(`#day-detail-body .hist-cat-toggle[data-meal="${mealKey}"]`);
  if (!btn) return;
  const info = categoryInfo(histPendingCategory[mealKey]);
  btn.style.setProperty('--cat-color', info.color);
  btn.textContent = `● ${info.label}`;
}

function addHistFoodItem(mealKey) {
  const card = document.querySelector(`#day-detail-body .meal-card[data-meal="${mealKey}"]`);
  const calInput = card.querySelector('.hist-cal-input');
  const proteinInput = card.querySelector('.hist-protein-input');
  const cal = evalCalExpr(calInput.value);
  if (cal === null) {
    calInput.focus();
    return;
  }
  const protein = proteinInput.value === '' ? 0 : evalCalExpr(proteinInput.value) ?? 0;
  const day = ensureDay(dayDetailDate);
  day.meals[mealKey].push({ id: uid(), category: histPendingCategory[mealKey], cal, protein });
  markDirty();
  histPendingCategory[mealKey] = 'protein';

  renderDayDetailEdit();
  const freshCard = document.querySelector(`#day-detail-body .meal-card[data-meal="${mealKey}"]`);
  freshCard.querySelector('.hist-cal-input').focus();
}

// 消耗输入跟记录页一样支持算式，确认后直接写回选中的历史日期。
function commitHistBurn() {
  const input = document.getElementById('day-detail-burn');
  const v = input.value.trim();
  const day = ensureDay(dayDetailDate);
  if (v === '') {
    day.burn = null;
  } else {
    const val = evalCalExpr(v);
    if (val === null) {
      input.focus();
      return;
    }
    day.burn = val;
  }
  markDirty();
  renderDayDetailEdit();
}

function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function daysInMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

function renderHistory() {
  const [y, m] = historyMonth.split('-').map(Number);
  document.getElementById('month-label').textContent = `${y}年${m}月`;
  document.getElementById('month-next').disabled = historyMonth >= todayKey().slice(0, 7);

  const total = daysInMonth(historyMonth);
  const today = todayKey();
  const rows = [];
  for (let d = 1; d <= total; d++) {
    const dateKey = `${historyMonth}-${String(d).padStart(2, '0')}`;
    if (dateKey > today) {
      rows.push({ date: dateKey, day: d, hasData: false, future: true, deficit: null });
      continue;
    }
    if (dateKey === today) {
      // 今天还在进行中，数字会一直大幅波动：不计入月总赤字，也不算「达成」，
      // 日历上跟无记录的日子一样按灰色显示（点进去仍能看到实时的当日明细）。
      rows.push({ date: dateKey, day: d, hasData: false, future: false, deficit: null });
      continue;
    }
    const day = getDay(dateKey);
    const hasData = totalIntake(day) > 0 || Number(day.burn) > 0;
    rows.push({ date: dateKey, day: d, hasData, future: false, deficit: hasData ? dayDeficit(day) : null });
  }

  renderKpis(rows);
  renderCalendar(rows, y, m);
}

function renderKpis(rows) {
  const withData = rows.filter((r) => r.hasData);
  const good = withData.filter((r) => r.deficit >= 0).length;
  const totalDeficit = withData.reduce((s, r) => s + r.deficit, 0);

  document.getElementById('kpi-row').innerHTML = `
    <div class="kpi-tile">
      <div class="kpi-label">达成赤字天数</div>
      <div class="kpi-value good">${good}<span class="kpi-value-sub"> / ${withData.length}</span></div>
    </div>
    <div class="kpi-tile">
      <div class="kpi-label">本月赤字合计</div>
      <div class="kpi-value ${totalDeficit >= 0 ? 'good' : 'critical'}">${Math.round(totalDeficit)}</div>
    </div>`;
}

function renderCalendar(rows, y, m) {
  const firstDow = new Date(y, m - 1, 1).getDay(); // 0=周日
  const leadBlanks = (firstDow + 6) % 7; // 转成周一开头
  const grid = document.getElementById('calendar-grid');
  const today = todayKey();

  let cells = '';
  for (let i = 0; i < leadBlanks; i++) cells += `<div class="cal-day empty"></div>`;
  rows.forEach((r) => {
    let cls = 'cal-day';
    if (r.date === today) cls += ' today';
    if (r.future) {
      cls += ' future';
    } else if (r.hasData) {
      cls += r.deficit >= 0 ? ' good' : ' critical';
    } else {
      cls += ' nodata';
    }
    const deficitText = r.hasData ? Math.round(r.deficit) : '';
    cells += `<div class="${cls}" data-date="${r.date}"><span class="cal-day-num">${r.day}</span><span class="cal-day-val">${deficitText}</span></div>`;
  });

  grid.innerHTML = cells;
  // 一个月可能占4~6周，行数不固定；按实际周数把可用高度均分，
  // 页面本身才能永远不用滑动，不会因为某些月份行数多就溢出。
  const weeks = Math.ceil((leadBlanks + rows.length) / 7);
  grid.style.gridTemplateRows = `repeat(${weeks}, 1fr)`;
}

window.initHistory = initHistory;
window.renderHistory = renderHistory;
