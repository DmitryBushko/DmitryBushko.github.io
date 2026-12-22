const API_URL = 'https://script.google.com/macros/s/AKfycbyk3r4-4mpoefoSd3A2VTCZZBiYbaN89xGco1pPTljQYma7WF-DyhE-aXIh80nwkMlO/exec';
const LOCAL_CACHE_KEY = 'family_budget_cache_v2';

const EXPENSE_CATEGORIES = [
  { name: 'Аренда', mode: 'shared_auto' },
  { name: 'Коммуналка', mode: 'shared_auto' },
  { name: 'Домашний и мобильный интернет', mode: 'shared_auto' },
  { name: 'Мобильная связь', mode: 'shared_auto' },
  { name: 'Обеды в столовой / на работе', mode: 'shared_auto' },
  { name: 'Продукты домой (база)', mode: 'shared_auto' },
  { name: 'Уборка и бытовая химия (база)', mode: 'shared_auto' },
  { name: 'Проезд / топливо (быт)', mode: 'shared_auto' },
  { name: 'Крупные покупки в дом', mode: 'shared_confirm' },
  { name: 'Техника и мебель', mode: 'shared_confirm' },
  { name: 'Доставка / кафе / рестораны', mode: 'shared_confirm' },
  { name: 'Путешествия и отдых', mode: 'shared_confirm' },
  { name: 'Подарки общие', mode: 'shared_confirm' },
  { name: 'Подписки общие', mode: 'shared_confirm' },
  { name: 'Ремонт / авто-расходы', mode: 'shared_confirm' },
  { name: 'Уход и косметика', mode: 'personal' },
  { name: 'Одежда и обувь', mode: 'personal' },
  { name: 'Кофе / перекусы вне дома', mode: 'personal' },
  { name: 'Хобби и игры', mode: 'personal' },
  { name: 'Стрижка / салон', mode: 'personal' },
  { name: 'Личные подписки', mode: 'personal' },
  { name: 'Дача в долг', mode: 'personal' },
  { name: 'Другое', mode: 'shared_confirm' }
];

const INCOME_CATEGORIES = [
  { name: 'Зарплата (з/п)' },
  { name: 'Допзаработок' },
  { name: 'Подарок' },
  { name: 'От партнёра' },
  { name: 'Возврат долга' },
  { name: 'Другое' }
];

const CART_CATEGORIES = [
  'Продукты домой',
  'Уборка и бытовая химия',
  'Уход и косметика',
  'Кофе / перекусы',
  'Техника и мелочи для дома',
  'Одежда',
  'Подарки / цветы',
  'Аптека',
  'Другое'
];

function nowMonthISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getTgUser() {
  const tg = window.Telegram?.WebApp;
  if (tg) {
    tg.ready();
    tg.expand();
    const u = tg.initDataUnsafe?.user;
    if (u && u.id) {
      return {
        tgUserId: String(u.id),
        firstName: String(u.first_name || '').trim(),
        lastName: String(u.last_name || '').trim()
      };
    }
  }
  // Фолбэк для теста в браузере вне Telegram
  let devId = localStorage.getItem('dev_tg_id');
  if (!devId) {
    devId = 'web_' + Math.random().toString(36).slice(2, 8);
    localStorage.setItem('dev_tg_id', devId);
  }
  return { tgUserId: devId, firstName: 'Гость', lastName: '' };
}

const tgUser = getTgUser();

let appState = {
  pairId: '',
  role: 'boy',
  themeMode: 'dark',
  currentMonth: nowMonthISO(),
  activeTab: 'overview',
  historyFilter: 'all',
  historySearch: '',
  expandedCards: { total: false, boy: false, girl: false },
  limits: { boy: 500, girl: 700 },
  members: { boy: null, girl: null },
  savings: { current: 0, target: 10000 },
  cart: [],
  transactions: [],
  notifications: []
};

let pendingCredentials = { login: '', password: '', takenRoles: { boy: false, girl: false } };
let txDraft = { kind: 'expense', category: '', mode: 'shared_auto' };
let overflowResolver = null;

function saveCache() {
  try {
    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify({
      pairId: appState.pairId,
      role: appState.role,
      themeMode: appState.themeMode,
      currentMonth: appState.currentMonth,
      limits: appState.limits,
      members: appState.members,
      savings: appState.savings,
      cart: appState.cart,
      transactions: appState.transactions
    }));
  } catch {}
}

function loadCache() {
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY);
    if (!raw) return;
    const p = JSON.parse(raw);
    appState = { ...appState, ...p };
  } catch {}
}

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove('show'), 3200);
}

async function apiPost(payload) {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      tgUserId: tgUser.tgUserId,
      firstName: tgUser.firstName,
      lastName: tgUser.lastName,
      ...payload
    })
  });
  const text = await res.text();
  return JSON.parse(text);
}

function applyServerPayload(data) {
  appState.pairId = data.pairId || appState.pairId;
  appState.role = data.role === 'girl' ? 'girl' : 'boy';
  appState.limits = data.limits || appState.limits;
  appState.members = data.members || appState.members;

  const myMember = appState.members?.[appState.role];
  if (myMember?.themeMode === 'light' || myMember?.themeMode === 'dark') {
    appState.themeMode = myMember.themeMode;
  } else {
    appState.themeMode = appState.role === 'girl' ? 'light' : 'dark';
  }

  if (Array.isArray(data.transactions)) {
    appState.transactions = data.transactions.slice().reverse();
  }
  if (Array.isArray(data.cart)) {
    appState.cart = data.cart;
  }
  if (data.state?.savings) {
    try {
      appState.savings = JSON.parse(data.state.savings);
    } catch {}
  }

  saveCache();
  applyTheme();
  showAppShell();
  render();
}

function applyTheme() {
  document.body.dataset.role = appState.role;
  document.body.dataset.theme = appState.themeMode;
}

function showAuthGate(step = 'login') {
  document.getElementById('appShell').classList.add('hidden');
  document.getElementById('authGate').classList.remove('hidden');
  const loginForm = document.getElementById('loginForm');
  const roleStep = document.getElementById('roleStep');
  if (step === 'role') {
    loginForm.classList.add('hidden');
    roleStep.classList.remove('hidden');
    document.getElementById('authTitle').textContent = 'Кто вы в этой паре?';
    const boyBtn = document.getElementById('pickBoyBtn');
    const girlBtn = document.getElementById('pickGirlBtn');
    boyBtn.disabled = Boolean(pendingCredentials.takenRoles.boy);
    girlBtn.disabled = Boolean(pendingCredentials.takenRoles.girl);
    document.getElementById('boyTakenHint').textContent = boyBtn.disabled ? 'Роль уже занята' : 'Строгий интерфейс';
    document.getElementById('girlTakenHint').textContent = girlBtn.disabled ? 'Роль уже занята' : 'Милый интерфейс';
  } else {
    roleStep.classList.add('hidden');
    loginForm.classList.remove('hidden');
    document.getElementById('authTitle').textContent = 'Вход в аккаунт пары';
  }
}

function showAppShell() {
  document.getElementById('authGate').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');
}

function displayName(role) {
  const m = appState.members?.[role];
  if (!m || !m.linked) return 'Ожидает входа';
  const full = `${m.firstName || ''} ${m.lastName || ''}`.trim();
  return full || 'Ожидает входа';
}

function formatMonthLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  const names = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
  return `${names[(m || 1) - 1]} ${y} г.`;
}

function computeBalances() {
  const res = {
    boy: { total: 0, shared: 0, personal: 0, spentMonth: 0, externalIncome: 0, debtGiven: 0, debtReturned: 0, transfersIn: 0 },
    girl: { total: 0, shared: 0, personal: 0, spentMonth: 0, externalIncome: 0, debtGiven: 0, debtReturned: 0, transfersIn: 0 }
  };

  for (const t of appState.transactions) {
    if (t.status === 'cancelled') continue;
    const actor = res[t.actor] ? t.actor : 'boy';
    const inMonth = String(t.date || '').startsWith(appState.currentMonth);
    const amt = Number(t.amount || 0);

    if (t.kind === 'income') {
      if (t.category === 'От партнёра') {
        const target = actor === 'boy' ? 'girl' : 'boy';
        res[target].personal += amt;
        if (inMonth) res[target].transfersIn += amt;
      } else if (t.category === 'Возврат долга') {
        res[actor].personal += amt;
        if (inMonth) res[actor].debtReturned += amt;
      } else {
        const half = Math.round(amt * 0.5);
        res[actor].shared += half;
        res[actor].personal += amt - half;
        if (inMonth) res[actor].externalIncome += amt;
      }
    } else if (t.kind === 'expense') {
      if (t.status === 'pending') continue;
      if (inMonth) {
        res[actor].spentMonth += amt;
        if (t.category === 'Дача в долг') res[actor].debtGiven += amt;
      }
      if (t.mode === 'personal') res[actor].personal -= amt;
      else res[actor].shared -= amt;
    }
  }

  for (const r of ['boy', 'girl']) {
    if (res[r].shared < 0) {
      res[r].personal += res[r].shared;
      res[r].shared = 0;
    }
    if (res[r].personal < 0) res[r].personal = 0;
    res[r].total = res[r].shared + res[r].personal;
  }
  return res;
}

function renderOverview(balances) {
  const isGirl = appState.role === 'girl';
  const partnerRole = isGirl ? 'boy' : 'girl';
  const meName = displayName(appState.role);
  const partnerName = displayName(partnerRole);
  const totalPair = balances.boy.total + balances.girl.total;
  const pct = Math.min(100, Math.round((appState.savings.current / Math.max(1, appState.savings.target)) * 100));

  const pendingForMe = appState.transactions.filter(t => t.status === 'pending' && t.actor !== appState.role);
  const pendingHtml = pendingForMe.length ? `
    <div class="card">
      <strong>На подтверждении</strong>
      ${pendingForMe.map(t => `
        <div class="tx-item">
          <div>
            <div><strong>${t.category}</strong> — ${Number(t.amount).toFixed(2)}</div>
            <div class="tx-meta">${t.date} ${t.note || ''}</div>
          </div>
          <div style="display:flex;gap:6px;">
            <button class="icon-btn" onclick="confirmPending('${t.id}', true)">✓</button>
            <button class="icon-btn" onclick="confirmPending('${t.id}', false)">✕</button>
          </div>
        </div>
      `).join('')}
    </div>
  ` : '';

  const boyCard = `
    <div class="card expandable" onclick="toggleExpand('boy')">
      <div class="card-title">${appState.role === 'boy' ? 'Мои деньги: ' + displayName('boy') : displayName('boy')}</div>
      <div class="big-num">${balances.boy.total.toFixed(2)}</div>
      <div class="expand-body ${appState.expandedCards.boy ? 'open' : ''}">
        <div class="sub-line"><span>Общие:</span><strong>${balances.boy.shared.toFixed(2)}</strong></div>
        <div class="sub-line"><span>Личные:</span><strong>${balances.boy.personal.toFixed(2)} / ${appState.limits.boy}</strong></div>
        <div class="sub-line"><span>Потрачено за месяц:</span><span class="neg">${balances.boy.spentMonth.toFixed(2)}</span></div>
      </div>
    </div>
  `;

  const girlCard = `
    <div class="card expandable" onclick="toggleExpand('girl')">
      <div class="card-title">${appState.role === 'girl' ? 'Мои деньги: ' + displayName('girl') : displayName('girl')}</div>
      <div class="big-num">${balances.girl.total.toFixed(2)}</div>
      <div class="expand-body ${appState.expandedCards.girl ? 'open' : ''}">
        <div class="sub-line"><span>Общие:</span><strong>${balances.girl.shared.toFixed(2)}</strong></div>
        <div class="sub-line"><span>Личные:</span><strong>${balances.girl.personal.toFixed(2)} / ${appState.limits.girl}</strong></div>
        <div class="sub-line"><span>Потрачено за месяц:</span><span class="neg">${balances.girl.spentMonth.toFixed(2)}</span></div>
      </div>
    </div>
  `;

  return `
    ${pendingHtml}
    <div class="card expandable" onclick="toggleExpand('total')">
      <div class="card-title">${isGirl ? 'У нас вместе 💕' : 'Всего денег сейчас'}</div>
      <div class="big-num">${totalPair.toFixed(2)}</div>
      <div class="expand-body ${appState.expandedCards.total ? 'open' : ''}">
        <div class="sub-line"><span>${meName}:</span><strong>${balances[appState.role].total.toFixed(2)}</strong></div>
        <div class="sub-line"><span>${partnerName}:</span><strong>${balances[partnerRole].total.toFixed(2)}</strong></div>
      </div>
    </div>
    ${isGirl ? girlCard + boyCard : boyCard + girlCard}
    <div class="actions">
      <button class="btn btn-expense" onclick="openTxSheet('expense')">− Расход</button>
      <button class="btn btn-income" onclick="openTxSheet('income')">+ Доход</button>
    </div>
    <div class="card">
      <div class="card-title">${isGirl ? 'Копилочка 🌸' : 'Накопления'}</div>
      <div class="sub-line"><strong>${Number(appState.savings.current || 0).toFixed(2)}</strong><span>Цель: ${Number(appState.savings.target || 0).toFixed(2)} (${pct}%)</span></div>
      <div class="progress"><div style="width:${pct}%"></div></div>
      <div class="row-2">
        <input type="number" id="savCurInput" value="${appState.savings.current || 0}" />
        <input type="number" id="savTgtInput" value="${appState.savings.target || 10000}" />
      </div>
      <button class="btn btn-ghost" style="margin-top:10px;" onclick="saveSavings()">Обновить накопления</button>
    </div>
  `;
}

function renderCart() {
  const opts = CART_CATEGORIES.map(c => `<option value="${c}">${c}</option>`).join('');
  const items = appState.cart.length ? appState.cart.map((it, idx) => `
    <div class="tx-item">
      <div>
        <div><strong>${it.name}</strong> — ${Number(it.amount || 0).toFixed(2)}</div>
        <div class="tx-meta">${it.category}</div>
      </div>
      <button class="icon-btn" onclick="removeCartItem(${idx})">✕</button>
    </div>
  `).join('') : '<div class="muted">Корзина пуста</div>';

  return `
    <div class="card">
      <h3 style="margin-top:0;">Корзина</h3>
      <input type="text" id="cartName" placeholder="Что купить" style="margin-bottom:8px;" />
      <input type="number" step="0.01" id="cartAmount" placeholder="Сумма" style="margin-bottom:8px;" />
      <select id="cartCat" style="width:100%;padding:12px;border-radius:14px;background:var(--surface-2);color:var(--text);border:1px solid var(--border);margin-bottom:10px;">${opts}</select>
      <button class="btn btn-primary" onclick="addCartItem()">Добавить</button>
    </div>
    <div class="card">
      ${items}
      ${appState.cart.length ? `<button class="btn btn-income" style="margin-top:12px;" onclick="moveCartToExpenses()">Перенести всё в расходы</button>` : ''}
    </div>
  `;
}

function renderHistory() {
  const filters = [
    ['all', 'Все'],
    ['mine', 'Мои'],
    ['partner', 'Партнёра'],
    ['income', 'Доходы'],
    ['expense', 'Расходы'],
    ['pending', 'На согласовании']
  ];
  const list = appState.transactions.filter(t => {
    if (appState.historyFilter === 'mine' && t.actor !== appState.role) return false;
    if (appState.historyFilter === 'partner' && t.actor === appState.role) return false;
    if (appState.historyFilter === 'income' && t.kind !== 'income') return false;
    if (appState.historyFilter === 'expense' && t.kind !== 'expense') return false;
    if (appState.historyFilter === 'pending' && t.status !== 'pending') return false;
    if (appState.historySearch) {
      const q = appState.historySearch.toLowerCase();
      if (!`${t.category} ${t.note} ${t.debtTarget}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  return `
    <div class="card">
      <div class="chips">
        ${filters.map(([k, l]) => `<button class="chip ${appState.historyFilter === k ? 'active' : ''}" onclick="setHistoryFilter('${k}')">${l}</button>`).join('')}
      </div>
      <input type="text" placeholder="Поиск..." value="${appState.historySearch}" oninput="appState.historySearch=this.value;render();" />
    </div>
    <div class="card">
      ${list.length ? list.map(t => `
        <div class="tx-item">
          <div>
            <div><strong>${t.category}</strong> ${t.status === 'pending' ? '<span class="tx-meta">(ожидает)</span>' : t.status === 'cancelled' ? '<span class="tx-meta">(отменено)</span>' : ''}</div>
            <div class="tx-meta">${t.date} ${t.time || ''} • ${displayName(t.actor)} ${t.note ? '• ' + t.note : ''}</div>
          </div>
          <div class="tx-amt ${t.kind === 'income' ? 'pos' : 'neg'}">${t.kind === 'income' ? '+' : '−'}${Number(t.amount || 0).toFixed(2)}</div>
        </div>
      `).join('') : '<div class="muted">Операций пока нет</div>'}
    </div>
  `;
}

function renderReport() {
  const txs = appState.transactions.filter(t => String(t.date || '').startsWith(appState.currentMonth) && t.status !== 'cancelled' && t.status !== 'pending');
  let income = 0, expense = 0;
  const byCat = {};
  txs.forEach(t => {
    if (t.kind === 'income') income += Number(t.amount || 0);
    else {
      expense += Number(t.amount || 0);
      byCat[t.category] = (byCat[t.category] || 0) + Number(t.amount || 0);
    }
  });
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const maxVal = cats[0]?.[1] || 1;

  return `
    <div class="card">
      <div class="sheet-head">
        <h3>Итог месяца</h3>
        <button class="btn btn-primary" style="width:auto;padding:8px 14px;font-size:13px;" onclick="openAiReport()">Отчёт для ИИ</button>
      </div>
      <div class="sub-line"><span>Доходы:</span><strong class="pos">+${income.toFixed(2)}</strong></div>
      <div class="sub-line"><span>Расходы:</span><strong class="neg">−${expense.toFixed(2)}</strong></div>
    </div>
    <div class="card">
      <h3 style="margin-top:0;">По категориям</h3>
      ${cats.length ? cats.map(([k, v]) => `
        <div class="bar-row">
          <div class="bar-head"><span>${k}</span><strong>${v.toFixed(2)}</strong></div>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.round((v / maxVal) * 100)}%"></div></div>
        </div>
      `).join('') : '<div class="muted">Нет расходов за месяц</div>'}
    </div>
    <div class="card">
      <h3 style="margin-top:0;">Аккаунт</h3>
      <div class="muted" style="margin-bottom:10px;">Вы: ${displayName(appState.role)} • Партнёр: ${displayName(appState.role === 'boy' ? 'girl' : 'boy')}</div>
      <button class="btn btn-ghost" onclick="logoutAccount()">Выйти / сменить пару</button>
    </div>
  `;
}

function render() {
  const me = displayName(appState.role);
  const partner = displayName(appState.role === 'boy' ? 'girl' : 'boy');
  document.getElementById('pairHeaderText').textContent = `${me} • ${partner}`;
  document.getElementById('monthLabel').textContent = formatMonthLabel(appState.currentMonth);
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === appState.activeTab));

  const balances = computeBalances();
  const main = document.getElementById('app');
  if (appState.activeTab === 'overview') main.innerHTML = renderOverview(balances);
  else if (appState.activeTab === 'cart') main.innerHTML = renderCart();
  else if (appState.activeTab === 'history') main.innerHTML = renderHistory();
  else if (appState.activeTab === 'report') main.innerHTML = renderReport();
}

function toggleExpand(k) { appState.expandedCards[k] = !appState.expandedCards[k]; render(); }
function setHistoryFilter(f) { appState.historyFilter = f; render(); }

function openTxSheet(kind) {
  txDraft.kind = kind;
  document.getElementById('txSheetTitle').textContent = kind === 'income' ? '+ Доход' : '− Расход';
  document.getElementById('txAmount').value = '';
  document.getElementById('txNote').value = '';
  document.getElementById('txCustomCategory').value = '';
  document.getElementById('txDebtTarget').value = '';
  document.getElementById('txDate').value = todayISO();
  document.getElementById('modeWrap').style.display = kind === 'expense' ? 'block' : 'none';

  const cats = kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  txDraft.category = cats[0].name;
  txDraft.mode = cats[0].mode || 'shared_auto';

  const grid = document.getElementById('categoryTiles');
  grid.innerHTML = cats.map((c, i) => `
    <button type="button" class="tile-btn ${i === 0 ? 'active' : ''}" data-cat="${c.name}" data-mode="${c.mode || 'shared_auto'}" onclick="selectCategoryTile(this)">
      ${c.name}
      ${kind === 'expense' ? `<span class="tile-sub">${c.mode === 'personal' ? 'Личное' : c.mode === 'shared_confirm' ? 'Вместе' : 'Общее'}</span>` : ''}
    </button>
  `).join('');

  syncModePills();
  syncExtraFields();
  document.getElementById('txSheet').classList.add('open');
}

function selectCategoryTile(btn) {
  document.querySelectorAll('#categoryTiles .tile-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  txDraft.category = btn.dataset.cat;
  if (txDraft.kind === 'expense') {
    txDraft.mode = btn.dataset.mode || 'shared_auto';
    syncModePills();
  }
  syncExtraFields();
}

function syncModePills() {
  document.querySelectorAll('#modePills .pill-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === txDraft.mode));
}

function syncExtraFields() {
  document.getElementById('customCatWrap').classList.toggle('hidden', txDraft.category !== 'Другое');
  const showDebt = txDraft.category === 'Дача в долг' || txDraft.category === 'Возврат долга';
  document.getElementById('debtWrap').classList.toggle('hidden', !showDebt);
}

function closeTxSheet() { document.getElementById('txSheet').classList.remove('open'); }
function onSheetBackdropClick(e) { if (e.target.id === 'txSheet') closeTxSheet(); }
function closeReportModal() { document.getElementById('reportModal').classList.remove('open'); }

function askOverflow(msg) {
  return new Promise(resolve => {
    overflowResolver = resolve;
    document.getElementById('overflowText').textContent = msg;
    document.getElementById('overflowModal').classList.add('open');
  });
}

async function handleTxSubmit(e) {
  e.preventDefault();
  const amount = parseFloat(document.getElementById('txAmount').value);
  if (!amount || amount <= 0) return;

  let category = txDraft.category;
  if (category === 'Другое') {
    const custom = document.getElementById('txCustomCategory').value.trim();
    if (custom) category = `Другое: ${custom}`;
  }

  const balances = computeBalances();
  const mode = txDraft.kind === 'expense' ? txDraft.mode : 'shared_auto';
  let status = 'confirmed';

  if (txDraft.kind === 'expense') {
    if (mode === 'shared_confirm') {
      status = 'pending';
    } else if (mode === 'shared_auto' && amount > balances[appState.role].shared) {
      const ok = await askOverflow('Общих средств не хватает, остаток спишется с личных. Продолжить?');
      if (!ok) return;
    } else if (mode === 'personal' && amount > balances[appState.role].personal) {
      const ok = await askOverflow('Личный остаток превышен. Продолжить?');
      if (!ok) return;
    }
  }

  const now = new Date();
  const tx = {
    id: 'tx_' + Date.now(),
    date: document.getElementById('txDate').value || todayISO(),
    time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
    actor: appState.role,
    kind: txDraft.kind,
    category,
    mode,
    status,
    amount,
    note: document.getElementById('txNote').value.trim(),
    debtTarget: document.getElementById('txDebtTarget').value.trim()
  };

  appState.transactions.unshift(tx);
  saveCache();
  closeTxSheet();
  render();

  try {
    const res = await apiPost({ action: 'add_tx', tx });
    if (!res.ok) showToast(`Ошибка сервера: ${res.error}`);
    else showToast(status === 'pending' ? 'Отправлено на подтверждение' : 'Сохранено');
  } catch {
    showToast('Сохранено локально (нет связи)');
  }
}

async function confirmPending(txId, accept) {
  const tx = appState.transactions.find(t => t.id === txId);
  if (!tx) return;
  tx.status = accept ? 'confirmed' : 'cancelled';
  saveCache();
  render();
  await apiPost({ action: 'update_tx_status', txId, status: tx.status });
}

async function saveSavings() {
  const cur = parseFloat(document.getElementById('savCurInput').value);
  const tgt = parseFloat(document.getElementById('savTgtInput').value);
  if (!Number.isNaN(cur) && cur >= 0) appState.savings.current = cur;
  if (!Number.isNaN(tgt) && tgt > 0) appState.savings.target = tgt;
  saveCache();
  render();
  await apiPost({ action: 'sync_state', savings: appState.savings });
  showToast('Накопления обновлены');
}

async function addCartItem() {
  const name = document.getElementById('cartName').value.trim();
  const amount = parseFloat(document.getElementById('cartAmount').value);
  const category = document.getElementById('cartCat').value;
  if (!name || !amount || amount <= 0) return;
  appState.cart.push({ id: 'c_' + Date.now(), name, amount, category });
  saveCache();
  render();
  await apiPost({ action: 'sync_cart', cart: appState.cart });
}

async function removeCartItem(idx) {
  appState.cart.splice(idx, 1);
  saveCache();
  render();
  await apiPost({ action: 'sync_cart', cart: appState.cart });
}

async function moveCartToExpenses() {
  const today = todayISO();
  for (const it of appState.cart) {
    const tx = {
      id: 'tx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      date: today,
      time: '19:00',
      actor: appState.role,
      kind: 'expense',
      category: it.category === 'Продукты домой' ? 'Продукты домой (база)' : it.category,
      mode: 'shared_auto',
      status: 'confirmed',
      amount: Number(it.amount || 0),
      note: `${it.name} (из корзины)`,
      debtTarget: ''
    };
    appState.transactions.unshift(tx);
    await apiPost({ action: 'add_tx', tx });
  }
  appState.cart = [];
  saveCache();
  render();
  await apiPost({ action: 'sync_cart', cart: [] });
  showToast('Корзина перенесена в расходы');
}

function openAiReport() {
  const txs = appState.transactions.filter(t => String(t.date || '').startsWith(appState.currentMonth) && t.status !== 'cancelled');
  const lines = [
    `ОТЧЁТ — ${formatMonthLabel(appState.currentMonth)}`,
    `Участники: ${displayName('boy')} / ${displayName('girl')}`,
    ...txs.map(t => `[${t.date}] ${displayName(t.actor)}: ${t.kind === 'income' ? '+' : '−'}${Number(t.amount).toFixed(2)} — ${t.category} (${t.mode}, ${t.status})`)
  ];
  document.getElementById('aiReportText').value = lines.join('\n');
  document.getElementById('reportModal').classList.add('open');
}

async function logoutAccount() {
  try { await apiPost({ action: 'logout' }); } catch {}
  localStorage.removeItem(LOCAL_CACHE_KEY);
  showAuthGate('login');
}

// События
document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const login = document.getElementById('authLogin').value.trim();
  const password = document.getElementById('authPassword').value.trim();
  try {
    const res = await apiPost({ action: 'verify_pair', login, password });
    if (!res.ok) {
      showToast(res.error === 'invalid_credentials' ? 'Неверный логин или пароль' : `Ошибка: ${res.error}`);
      return;
    }
    pendingCredentials = { login, password, takenRoles: res.takenRoles || { boy: false, girl: false } };
    showAuthGate('role');
  } catch {
    showToast('Нет связи с сервером');
  }
});

async function bindSelectedRole(role) {
  try {
    const res = await apiPost({
      action: 'bind_role',
      login: pendingCredentials.login,
      password: pendingCredentials.password,
      role
    });
    if (!res.ok) {
      showToast(res.error === 'role_taken' ? 'Эта роль уже занята партнёром' : `Ошибка: ${res.error}`);
      return;
    }
    applyServerPayload(res);
    showToast('Аккаунт привязан');
  } catch {
    showToast('Ошибка привязки');
  }
}

document.getElementById('pickBoyBtn').addEventListener('click', () => bindSelectedRole('boy'));
document.getElementById('pickGirlBtn').addEventListener('click', () => bindSelectedRole('girl'));
document.getElementById('backToLoginBtn').addEventListener('click', () => showAuthGate('login'));

document.querySelectorAll('#modePills .pill-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    txDraft.mode = btn.dataset.mode;
    syncModePills();
  });
});

document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    appState.activeTab = btn.dataset.tab;
    render();
  });
});

document.getElementById('monthPrev').addEventListener('click', () => {
  const [y, m] = appState.currentMonth.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  appState.currentMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  render();
});

document.getElementById('monthNext').addEventListener('click', () => {
  const [y, m] = appState.currentMonth.split('-').map(Number);
  const d = new Date(y, m, 1);
  appState.currentMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  render();
});

document.getElementById('themeToggleBtn').addEventListener('click', async () => {
  appState.themeMode = appState.themeMode === 'dark' ? 'light' : 'dark';
  applyTheme();
  saveCache();
  try { await apiPost({ action: 'set_theme', themeMode: appState.themeMode }); } catch {}
});

document.getElementById('refreshBtn').addEventListener('click', async () => {
  try {
    const res = await apiPost({ action: 'pull' });
    if (res.ok) {
      applyServerPayload(res);
      showToast('Обновлено');
    }
  } catch {
    showToast('Ошибка обновления');
  }
});

document.getElementById('txForm').addEventListener('submit', handleTxSubmit);
document.getElementById('overflowCancel').addEventListener('click', () => {
  document.getElementById('overflowModal').classList.remove('open');
  if (overflowResolver) overflowResolver(false);
});
document.getElementById('overflowConfirm').addEventListener('click', () => {
  document.getElementById('overflowModal').classList.remove('open');
  if (overflowResolver) overflowResolver(true);
});
document.getElementById('copyReportBtn').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(document.getElementById('aiReportText').value);
    showToast('Скопировано');
  } catch {
    showToast('Скопируйте вручную');
  }
});

// Старт: пробуем авто-вход по tg_user_id
(async function init() {
  loadCache();
  if (!API_URL || API_URL.includes('ВАШ_НОВЫЙ_DEPLOYMENT_ID')) {
    showAuthGate('login');
    return;
  }
  try {
    const res = await apiPost({ action: 'auth_check' });
    if (res.ok) {
      applyServerPayload(res);
      return;
    }
  } catch {}
  showAuthGate('login');
})();
