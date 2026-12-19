const STORAGE_KEY = 'couple_budget_miniapp_split_v1';
// Укажите URL вашего бэкенда (Apps Script / Cloudflare Worker).
// Белый список ID и проверка initData должны находиться ТОЛЬКО на сервере.
const API_URL = 'https://script.google.com/macros/s/AKfycbwMIzRODM4b8nJRbcbT_s5vri-MYxHbFoqNQcC0Dnq8bYlN24UYCa5VdK-GVUvJKR_FEA/exec';
// Если true — при отказе сервера (forbidden) или отсутствии initData в Telegram доступ закрывается.
const REQUIRE_SERVER_AUTH = false;

const EXPENSE_CATEGORIES = [
  { id: 'rent', name: 'Аренда', mode: 'shared_auto', group: 'shared' },
  { id: 'utilities', name: 'Коммуналка', mode: 'shared_auto', group: 'shared' },
  { id: 'internet', name: 'Домашний и мобильный интернет', mode: 'shared_auto', group: 'shared' },
  { id: 'mobile', name: 'Мобильная связь', mode: 'shared_auto', group: 'shared' },
  { id: 'canteen', name: 'Обеды в столовой / на работе', mode: 'shared_auto', group: 'shared' },
  { id: 'groceries_base', name: 'Продукты домой (база)', mode: 'shared_auto', group: 'shared' },
  { id: 'cleaning_base', name: 'Уборка и бытовая химия (база)', mode: 'shared_auto', group: 'shared' },
  { id: 'transport_base', name: 'Проезд / топливо (быт)', mode: 'shared_auto', group: 'shared' },

  { id: 'home_big', name: 'Крупные покупки в дом', mode: 'shared_confirm', group: 'confirm' },
  { id: 'appliances', name: 'Техника и мебель', mode: 'shared_confirm', group: 'confirm' },
  { id: 'delivery', name: 'Доставка / кафе / рестораны', mode: 'shared_confirm', group: 'confirm' },
  { id: 'travel', name: 'Путешествия и отдых', mode: 'shared_confirm', group: 'confirm' },
  { id: 'gifts_shared', name: 'Подарки общие', mode: 'shared_confirm', group: 'confirm' },
  { id: 'subs_shared', name: 'Подписки общие', mode: 'shared_confirm', group: 'confirm' },
  { id: 'auto_repair', name: 'Ремонт / авто-расходы', mode: 'shared_confirm', group: 'confirm' },

  { id: 'skincare', name: 'Уход и косметика', mode: 'personal', group: 'personal' },
  { id: 'clothes', name: 'Одежда и обувь', mode: 'personal', group: 'personal' },
  { id: 'coffee', name: 'Кофе / перекусы вне дома', mode: 'personal', group: 'personal' },
  { id: 'hobby', name: 'Хобби и игры', mode: 'personal', group: 'personal' },
  { id: 'salon', name: 'Стрижка / салон', mode: 'personal', group: 'personal' },
  { id: 'subs_personal', name: 'Личные подписки', mode: 'personal', group: 'personal' },
  { id: 'debt_give', name: 'Дача в долг', mode: 'personal', group: 'debt' },

  { id: 'other', name: 'Другое', mode: 'shared_confirm', group: 'confirm' }
];

const INCOME_CATEGORIES = [
  { id: 'salary', name: 'Зарплата (з/п)', external: true },
  { id: 'side', name: 'Допзаработок', external: true },
  { id: 'gift', name: 'Подарок', external: true },
  { id: 'from_partner', name: 'От партнёра', external: false },
  { id: 'debt_return', name: 'Возврат долга', external: false },
  { id: 'income_other', name: 'Другое', external: true }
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

function defaultState() {
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return {
    activeProfile: 'boy',
    currentMonth: ym,
    activeTab: 'overview',
    historyFilter: 'all',
    historySearch: '',
    expandedCards: { total: false, boy: false, girl: false },
    profiles: {
      boy: { role: 'boy', firstName: 'Профиль 1', lastName: '', personalLimit: 500, sharedPool: 0, personalPool: 0 },
      girl: { role: 'girl', firstName: 'Профиль 2', lastName: '', personalLimit: 700, sharedPool: 0, personalPool: 0 }
    },
    savings: { current: 0, target: 10000 },
    cart: [],
    notifications: [],
    transactions: []
  };
}

let state = loadState();
let pendingTxDraft = null;
let pendingOverflowResolver = null;
let isAccessAllowed = true;

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    const base = defaultState();
    // Не сохраняем сырые user_id в локальном состоянии
    const boy = { ...base.profiles.boy, ...(parsed.profiles?.boy || {}) };
    const girl = { ...base.profiles.girl, ...(parsed.profiles?.girl || {}) };
    delete boy.id;
    delete girl.id;
    return {
      ...base,
      ...parsed,
      profiles: { boy, girl }
    };
  } catch {
    return defaultState();
  }
}

function saveState() {
  const safeCopy = {
    ...state,
    profiles: {
      boy: { ...state.profiles.boy },
      girl: { ...state.profiles.girl }
    }
  };
  delete safeCopy.profiles.boy.id;
  delete safeCopy.profiles.girl.id;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(safeCopy));
}

function setLocked(locked) {
  isAccessAllowed = !locked;
  document.body.classList.toggle('locked', locked);
}

function closeTelegramApp() {
  const tg = window.Telegram?.WebApp;
  if (tg?.close) tg.close();
}

function getInitData() {
  return window.Telegram?.WebApp?.initData || '';
}

function syncTelegramUser() {
  const tg = window.Telegram?.WebApp;
  if (!tg) return;
  tg.ready();
  tg.expand();
  const u = tg.initDataUnsafe?.user;
  if (u?.first_name) {
    state.profiles[state.activeProfile].firstName = u.first_name;
    state.profiles[state.activeProfile].lastName = u.last_name || '';
  }
}

async function pullFromSheet(showMsg = false) {
  if (!API_URL || API_URL.includes('ВАШ_ID')) {
    if (REQUIRE_SERVER_AUTH) setLocked(true);
    return;
  }

  const initData = getInitData();
  if (!initData && REQUIRE_SERVER_AUTH) {
    setLocked(true);
    return;
  }

  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'pull', initData })
    });
    const data = await res.json();

    if (!data.ok) {
      if (data.error === 'forbidden') {
        setLocked(true);
        return;
      }
      if (showMsg) showToast('Ошибка авторизации');
      return;
    }

    setLocked(false);

    if (data.role === 'boy' || data.role === 'girl') {
      state.activeProfile = data.role;
      const u = window.Telegram?.WebApp?.initDataUnsafe?.user;
      if (u?.first_name) {
        state.profiles[data.role].firstName = u.first_name;
        state.profiles[data.role].lastName = u.last_name || '';
      }
    }
    if (Array.isArray(data.transactions)) {
      state.transactions = data.transactions.reverse();
    }
    if (Array.isArray(data.cart)) {
      state.cart = data.cart;
    }
    if (data.state && data.state.savings) {
      try {
        state.savings = JSON.parse(data.state.savings);
      } catch {}
    }

    saveState();
    render();
    if (showMsg) showToast('Синхронизировано с таблицей');
  } catch {
    if (showMsg) showToast('Ошибка связи с таблицей');
  }
}

async function pushToSheet(payload) {
  if (!isAccessAllowed) return;
  if (!API_URL || API_URL.includes('ВАШ_ID')) return;

  const initData = getInitData();
  if (!initData) {
    showToast('Нет initData (откройте из Telegram)');
    return;
  }

  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ initData, ...payload })
    });

    const rawText = await res.text();
    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      console.error('GAS non-JSON response:', rawText.slice(0, 300));
      showToast('Ответ сервера не JSON (проверьте доступ Web App)');
      return;
    }

    if (!data.ok) {
      console.error('GAS error:', data);
      if (data.error === 'forbidden') {
        setLocked(true);
      } else {
        showToast(`Ошибка таблицы: ${data.error || 'unknown'}`);
      }
    }
  } catch (err) {
    console.error('pushToSheet network error:', err);
    showToast('Сохранено локально (нет связи)');
  }
}


function showToast(msg) {
  if (!isAccessAllowed) return;
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove('show'), 2800);
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatMonthLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  const names = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
  return `${names[m - 1]} ${y} г.`;
}

function shiftMonth(delta) {
  const [y, m] = state.currentMonth.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  state.currentMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  saveState();
  render();
}

function computeBalances() {
  const res = {
    boy: { total: 0, shared: 0, personal: 0, spentMonth: 0, externalIncome: 0, debtGiven: 0, debtReturned: 0, transfersIn: 0 },
    girl: { total: 0, shared: 0, personal: 0, spentMonth: 0, externalIncome: 0, debtGiven: 0, debtReturned: 0, transfersIn: 0 }
  };

  res.boy.shared = state.profiles.boy.sharedPool;
  res.boy.personal = state.profiles.boy.personalPool;
  res.girl.shared = state.profiles.girl.sharedPool;
  res.girl.personal = state.profiles.girl.personalPool;

  for (const t of state.transactions) {
    if (t.status === 'cancelled') continue;
    const actor = res[t.actor] ? t.actor : 'boy';
    const inMonth = t.date.startsWith(state.currentMonth);

    if (t.kind === 'income') {
      if (t.category === 'От партнёра') {
        const target = actor === 'boy' ? 'girl' : 'boy';
        res[target].personal += t.amount;
        if (inMonth) res[target].transfersIn += t.amount;
      } else if (t.category === 'Возврат долга') {
        res[actor].personal += t.amount;
        if (inMonth) res[actor].debtReturned += t.amount;
      } else {
        res[actor].shared += Math.round(t.amount * 0.5);
        res[actor].personal += t.amount - Math.round(t.amount * 0.5);
        if (inMonth) res[actor].externalIncome += t.amount;
      }
    } else if (t.kind === 'expense') {
      if (t.status === 'pending') continue;
      if (inMonth) {
        res[actor].spentMonth += t.amount;
        if (t.category === 'Дача в долг') res[actor].debtGiven += t.amount;
      }
      if (t.mode === 'personal') {
        res[actor].personal -= t.amount;
      } else {
        res[actor].shared -= t.amount;
      }
    }
  }

  for (const p of ['boy', 'girl']) {
    if (res[p].shared < 0) {
      const deficit = Math.abs(res[p].shared);
      res[p].shared = 0;
      res[p].personal -= deficit;
    }
    if (res[p].personal < 0) res[p].personal = 0;
    res[p].total = res[p].shared + res[p].personal;
  }

  return res;
}

function openTxModal(kind) {
  pendingTxDraft = { kind };
  document.getElementById('txModalTitle').textContent = kind === 'income' ? '+ Доход' : '− Расход';
  document.getElementById('txAmount').value = '';
  document.getElementById('txNote').value = '';
  document.getElementById('txCustomCategory').value = '';
  document.getElementById('txCustomCategory').style.display = 'none';
  document.getElementById('txDebtTarget').value = '';
  document.getElementById('txDebtTarget').style.display = 'none';
  document.getElementById('txDate').value = todayISO();

  const sel = document.getElementById('txCategory');
  sel.innerHTML = '';
  const list = kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  list.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.name;
    opt.textContent = kind === 'expense'
      ? `${c.name} (${c.mode === 'shared_auto' ? 'Общее' : c.mode === 'shared_confirm' ? 'Вместе' : 'Личное'})`
      : c.name;
    sel.appendChild(opt);
  });

  const modeWrap = document.getElementById('txModeWrap');
  modeWrap.style.display = kind === 'expense' ? 'block' : 'none';
  if (kind === 'expense') onCategoryChange();

  document.getElementById('txModal').classList.add('open');
}

function onCategoryChange() {
  const val = document.getElementById('txCategory').value;
  const cat = EXPENSE_CATEGORIES.find(c => c.name === val);
  document.getElementById('txCustomCategory').style.display = val === 'Другое' ? 'block' : 'none';
  document.getElementById('txDebtTarget').style.display = (val === 'Дача в долг' || val === 'Возврат долга') ? 'block' : 'none';
  if (cat && pendingTxDraft?.kind === 'expense') {
    document.getElementById('txMode').value = cat.mode;
  }
}

function askOverflow(message) {
  return new Promise(resolve => {
    pendingOverflowResolver = resolve;
    document.getElementById('overflowText').textContent = message;
    document.getElementById('overflowModal').classList.add('open');
  });
}

function closeModal(id) {
  document.getElementById(id).classList.remove('open');
}

async function handleTxSubmit(e) {
  e.preventDefault();
  const kind = pendingTxDraft?.kind || 'expense';
  const amount = parseFloat(document.getElementById('txAmount').value);
  if (!amount || amount <= 0) return;

  let category = document.getElementById('txCategory').value;
  if (category === 'Другое') {
    const custom = document.getElementById('txCustomCategory').value.trim();
    category = custom ? `Другое: ${custom}` : 'Другое';
  }

  const date = document.getElementById('txDate').value || todayISO();
  const note = document.getElementById('txNote').value.trim();
  const debtTarget = document.getElementById('txDebtTarget').value.trim();
  const actor = state.activeProfile;
  const balances = computeBalances();

  let mode = 'personal';
  let status = 'confirmed';
  let personalOverflow = false;

  if (kind === 'expense') {
    mode = document.getElementById('txMode').value;
    if (mode === 'shared_confirm') {
      status = 'pending';
      const partner = actor === 'boy' ? 'girl' : 'boy';
      state.notifications.unshift({
        id: 'n_' + Date.now(),
        forProfile: partner,
        text: `Запрос на «Вместе»: ${category} — ${amount.toFixed(2)}`,
        txId: null
      });
    } else if (mode === 'shared_auto') {
      if (amount > balances[actor].shared) {
        const deficit = (amount - balances[actor].shared).toFixed(2);
        const ok = await askOverflow(`Общих средств не хватает. ${deficit} уйдёт из личных средств. Подтвердить?`);
        if (!ok) return;
      }
    } else if (mode === 'personal') {
      if (amount > balances[actor].personal) {
        const over = (amount - balances[actor].personal).toFixed(2);
        const ok = await askOverflow(`Личный остаток превышен на ${over}. Партнёру уйдёт уведомление о перерасходе. Продолжить?`);
        if (!ok) return;
        personalOverflow = true;
        const partner = actor === 'boy' ? 'girl' : 'boy';
        state.notifications.unshift({
          id: 'n_' + Date.now(),
          forProfile: partner,
          text: `Уведомление: перерасход личного лимита на ${over} (${category})`,
          txId: null
        });
      }
    }
  }

  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const txId = 'tx_' + Date.now();
  const newTx = {
    id: txId, date, time, actor, kind, category, mode, status, amount, note, debtTarget
  };

  state.transactions.unshift(newTx);
  if (status === 'pending' && state.notifications[0]) {
    state.notifications[0].txId = txId;
  }

  saveState();

  const notifyEvent = status === 'pending' ? 'shared_confirm' : (personalOverflow ? 'personal_overflow' : '');
  pushToSheet({
    action: 'add_tx',
    tx: newTx,
    notifyEvent,
    notifySummary: `${category} — ${amount.toFixed(2)}`
  });

  closeModal('txModal');
  render();
  showToast(status === 'pending' ? 'Отправлено на подтверждение партнёру' : 'Операция сохранена');
}

function confirmPending(txId, accept) {
  const tx = state.transactions.find(t => t.id === txId);
  if (!tx) return;
  tx.status = accept ? 'confirmed' : 'cancelled';
  state.notifications = state.notifications.filter(n => n.txId !== txId);
  saveState();
  pushToSheet({ action: 'update_tx_status', txId, status: tx.status });
  render();
  showToast(accept ? 'Совместная трата подтверждена' : 'Совместная трата отменена');
}

function renderOverview(balances) {
  const isGirl = state.activeProfile === 'girl';
  const me = balances[state.activeProfile];
  const partnerKey = state.activeProfile === 'boy' ? 'girl' : 'boy';
  const partner = balances[partnerKey];
  const totalPair = me.total + partner.total;
  const pct = Math.min(100, Math.round((state.savings.current / Math.max(1, state.savings.target)) * 100));

  const myNotifs = state.notifications.filter(n => n.forProfile === state.activeProfile);
  const pendingItems = state.transactions.filter(t => t.status === 'pending' && t.actor !== state.activeProfile);

  let notifHtml = '';
  if (pendingItems.length) {
    notifHtml += `<div class="card"><strong>На подтверждении</strong>` + pendingItems.map(t => `
      <div class="tx-item">
        <div>
          <div><strong>${t.category}</strong> — ${t.amount.toFixed(2)}</div>
          <div class="tx-meta">${t.date} ${t.note || ''}</div>
        </div>
        <div style="display:flex;gap:6px;">
          <button class="icon-btn" onclick="confirmPending('${t.id}', true)">✓</button>
          <button class="icon-btn" onclick="confirmPending('${t.id}', false)">✕</button>
        </div>
      </div>
    `).join('') + `</div>`;
  }
  if (myNotifs.length) {
    notifHtml += `<div class="card">` + myNotifs.map(n => `<div class="tx-meta" style="margin:4px 0;">🔔 ${n.text}</div>`).join('') + `</div>`;
  }

  const cardBoy = `
    <div class="card expandable" onclick="toggleExpand('boy')">
      <div class="card-title">${isGirl ? 'Деньги партнёра (' + state.profiles.boy.firstName + ')' : state.profiles.boy.firstName}</div>
      <div class="big-num">${balances.boy.total.toFixed(2)}</div>
      <div class="expand-body ${state.expandedCards.boy ? 'open' : ''}">
        <div class="sub-line"><span>Общие / на быт:</span><strong>${balances.boy.shared.toFixed(2)}</strong></div>
        <div class="sub-line"><span>Личное (остаток):</span><strong>${balances.boy.personal.toFixed(2)} / ${state.profiles.boy.personalLimit}</strong></div>
        <div class="sub-line"><span>Потрачено за месяц:</span><span class="neg">${balances.boy.spentMonth.toFixed(2)}</span></div>
      </div>
    </div>
  `;

  const cardGirl = `
    <div class="card expandable" onclick="toggleExpand('girl')">
      <div class="card-title">${isGirl ? 'Мои деньги всего ✨' : state.profiles.girl.firstName}</div>
      <div class="big-num">${balances.girl.total.toFixed(2)}</div>
      <div class="expand-body ${state.expandedCards.girl ? 'open' : ''}">
        <div class="sub-line"><span>Общие / на быт:</span><strong>${balances.girl.shared.toFixed(2)}</strong></div>
        <div class="sub-line"><span>Личное (остаток):</span><strong>${balances.girl.personal.toFixed(2)} / ${state.profiles.girl.personalLimit}</strong></div>
        <div class="sub-line"><span>Потрачено за месяц:</span><span class="neg">${balances.girl.spentMonth.toFixed(2)}</span></div>
      </div>
    </div>
  `;

  return `
    ${notifHtml}
    <div class="card expandable" onclick="toggleExpand('total')">
      <div class="card-title">${isGirl ? 'У нас всего 💕' : 'Всего денег сейчас'}</div>
      <div class="big-num">${totalPair.toFixed(2)}</div>
      <div class="expand-body ${state.expandedCards.total ? 'open' : ''}">
        <div class="sub-line"><span>Ваш текущий баланс:</span><strong>${me.total.toFixed(2)}</strong></div>
        <div class="sub-line"><span>Баланс партнёра:</span><strong>${partner.total.toFixed(2)}</strong></div>
      </div>
    </div>
    ${isGirl ? cardGirl + cardBoy : cardBoy + cardGirl}
    <div class="actions">
      <button class="btn btn-expense" onclick="openTxModal('expense')">− Расход</button>
      <button class="btn btn-income" onclick="openTxModal('income')">+ Доход</button>
    </div>
    <div class="card">
      <div class="card-title">${isGirl ? 'Копилочка 🌸' : 'Накопления'}</div>
      <div style="display:flex;justify-content:space-between;font-weight:700;">
        <span>${state.savings.current.toFixed(2)}</span>
        <span>Цель: ${state.savings.target.toFixed(2)} (${pct}%)</span>
      </div>
      <div class="progress"><div style="width:${pct}%"></div></div>
      <div class="row">
        <input type="number" id="savCurrentInput" value="${state.savings.current}" placeholder="Текущая сумма" />
        <input type="number" id="savTargetInput" value="${state.savings.target}" placeholder="Цель" />
      </div>
      <button class="btn btn-ghost" style="width:100%;" onclick="saveSavings()">Обновить цифры</button>
    </div>
  `;
}

function toggleExpand(key) {
  state.expandedCards[key] = !state.expandedCards[key];
  saveState();
  render();
}

function saveSavings() {
  const cur = parseFloat(document.getElementById('savCurrentInput').value);
  const tgt = parseFloat(document.getElementById('savTargetInput').value);
  if (!Number.isNaN(cur) && cur >= 0) state.savings.current = cur;
  if (!Number.isNaN(tgt) && tgt > 0) state.savings.target = tgt;
  saveState();
  pushToSheet({ action: 'sync_state', savings: state.savings });
  render();
  showToast('Накопления обновлены');
}

function renderCart() {
  const opts = CART_CATEGORIES.map(c => `<option value="${c}">${c}</option>`).join('');
  const itemsHtml = state.cart.length ? state.cart.map((it, idx) => `
    <div class="tx-item">
      <div>
        <div><strong>${it.name}</strong> — ${it.amount.toFixed(2)}</div>
        <div class="tx-meta">${it.category}</div>
      </div>
      <button class="icon-btn" onclick="removeCartItem(${idx})">✕</button>
    </div>
  `).join('') : '<div class="tx-meta">Корзина пуста</div>';

  return `
    <div class="card">
      <h3 style="margin-top:0;">Корзина для магазина</h3>
      <input type="text" id="cartName" placeholder="Что берём (например, молоко, хлеб)" />
      <input type="number" step="0.01" id="cartAmount" placeholder="Цена" />
      <select id="cartCat">${opts}</select>
      <button class="btn btn-primary" onclick="addCartItem()">Добавить в корзину</button>
    </div>
    <div class="card">
      ${itemsHtml}
      ${state.cart.length ? `<button class="btn btn-income" style="width:100%;margin-top:12px;" onclick="moveCartToExpenses()">Перенести всё в расходы</button>` : ''}
    </div>
  `;
}

function addCartItem() {
  const name = document.getElementById('cartName').value.trim();
  const amount = parseFloat(document.getElementById('cartAmount').value);
  const category = document.getElementById('cartCat').value || 'Продукты домой';
  if (!name || !amount || amount <= 0) return;
  state.cart.push({ name, amount, category });
  saveState();
  render();
}

function removeCartItem(idx) {
  state.cart.splice(idx, 1);
  saveState();
  render();
}

function moveCartToExpenses() {
  const today = todayISO();
  for (const it of state.cart) {
    const tx = {
      id: 'tx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      date: today,
      time: '19:00',
      actor: state.activeProfile,
      kind: 'expense',
      category: it.category === 'Продукты домой' ? 'Продукты домой (база)' : it.category,
      mode: 'shared_auto',
      status: 'confirmed',
      amount: it.amount,
      note: `${it.name} (из корзины)`,
      debtTarget: ''
    };
    state.transactions.unshift(tx);
    pushToSheet({ action: 'add_tx', tx });
  }
  state.cart = [];
  saveState();
  render();
  showToast('Корзина перенесена в расходы');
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

  const list = state.transactions.filter(t => {
    if (state.historyFilter === 'mine' && t.actor !== state.activeProfile) return false;
    if (state.historyFilter === 'partner' && t.actor === state.activeProfile) return false;
    if (state.historyFilter === 'income' && t.kind !== 'income') return false;
    if (state.historyFilter === 'expense' && t.kind !== 'expense') return false;
    if (state.historyFilter === 'pending' && t.status !== 'pending') return false;
    if (state.historySearch) {
      const q = state.historySearch.toLowerCase();
      const hay = `${t.category} ${t.note} ${t.debtTarget}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return `
    <div class="card">
      <div class="chips">
        ${filters.map(([k, l]) => `<button class="chip ${state.historyFilter === k ? 'active' : ''}" onclick="setHistoryFilter('${k}')">${l}</button>`).join('')}
      </div>
      <input type="text" placeholder="Поиск по категории или комментарию..." value="${state.historySearch}" oninput="setHistorySearch(this.value)" />
    </div>
    <div class="card">
      ${list.length ? list.map(t => `
        <div class="tx-item">
          <div>
            <div><strong>${t.category}</strong> ${t.status === 'pending' ? '<span class="tx-meta">(ожидает)</span>' : t.status === 'cancelled' ? '<span class="tx-meta">(отменено)</span>' : ''}</div>
            <div class="tx-meta">${t.date} ${t.time || ''} • ${state.profiles[t.actor].firstName} ${t.note ? '• ' + t.note : ''} ${t.debtTarget ? '• ' + t.debtTarget : ''}</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="tx-amt ${t.kind === 'income' ? 'pos' : 'neg'}">${t.kind === 'income' ? '+' : '−'}${t.amount.toFixed(2)}</span>
            <button class="icon-btn" onclick="deleteTx('${t.id}')">🗑</button>
          </div>
        </div>
      `).join('') : '<div class="tx-meta">Записей нет</div>'}
    </div>
  `;
}

function setHistoryFilter(f) { state.historyFilter = f; render(); }
function setHistorySearch(q) { state.historySearch = q; render(); }
function deleteTx(id) {
  state.transactions = state.transactions.filter(t => t.id !== id);
  saveState();
  render();
}

function buildMonthStats(ym) {
  const txs = state.transactions.filter(t => t.date.startsWith(ym) && t.status !== 'cancelled');
  let externalIncome = 0;
  let expenses = 0;
  let transfers = 0;
  let debtGiven = 0;
  let debtReturned = 0;
  const byCat = {};
  const byActor = { boy: { income: 0, expense: 0 }, girl: { income: 0, expense: 0 } };

  for (const t of txs) {
    if (t.status === 'pending') continue;
    if (t.kind === 'income') {
      if (t.category === 'От партнёра') {
        transfers += t.amount;
      } else if (t.category === 'Возврат долга') {
        debtReturned += t.amount;
      } else {
        externalIncome += t.amount;
        byActor[t.actor].income += t.amount;
      }
    } else {
      expenses += t.amount;
      byActor[t.actor].expense += t.amount;
      if (t.category === 'Дача в долг') debtGiven += t.amount;
      byCat[t.category] = (byCat[t.category] || 0) + t.amount;
    }
  }

  return { txs, externalIncome, expenses, transfers, debtGiven, debtReturned, byCat, byActor };
}

function renderReport() {
  const s = buildMonthStats(state.currentMonth);
  const cats = Object.entries(s.byCat).sort((a, b) => b[1] - a[1]);
  const maxCat = cats[0]?.[1] || 1;

  return `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <h3 style="margin:0;">Итог месяца</h3>
        <button class="btn btn-primary" style="width:auto;padding:8px 14px;font-size:13px;" onclick="openAiReport()">Отчёт для ИИ</button>
      </div>
      <div class="sub-line"><span>Внешний доход (без долгов и переводов):</span><strong class="pos">+${s.externalIncome.toFixed(2)}</strong></div>
      <div class="sub-line"><span>Расходы за месяц:</span><strong class="neg">−${s.expenses.toFixed(2)}</strong></div>
      <div class="sub-line"><span>Внутренние переводы:</span><strong>${s.transfers.toFixed(2)}</strong></div>
      <div class="sub-line"><span>Долги (дано / возвращено):</span><strong>${s.debtGiven.toFixed(2)} / ${s.debtReturned.toFixed(2)}</strong></div>
    </div>
    <div class="card">
      <h3 style="margin-top:0;">Расходы по категориям</h3>
      ${cats.length ? cats.map(([k, v]) => `
        <div class="bar-row">
          <div class="bar-head"><span>${k}</span><strong>${v.toFixed(2)}</strong></div>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.round((v / maxCat) * 100)}%"></div></div>
        </div>
      `).join('') : '<div class="tx-meta">Нет расходов за выбранный месяц</div>'}
    </div>
    <div class="card">
      <h3 style="margin-top:0;">Режим профиля (локальный тест)</h3>
      <div class="row">
        <button class="btn btn-ghost col" onclick="switchProfile('boy')">Профиль: ${state.profiles.boy.firstName}</button>
        <button class="btn btn-ghost col" onclick="switchProfile('girl')">Профиль: ${state.profiles.girl.firstName}</button>
      </div>
      <div class="tx-meta" style="margin-top:8px;">ID пользователей хранятся только на сервере (Apps Script / Worker) и не записываются в репозиторий.</div>
    </div>
  `;
}

function switchProfile(p) {
  state.activeProfile = p;
  saveState();
  render();
}

function openAiReport() {
  const s = buildMonthStats(state.currentMonth);
  const pBoy = state.profiles.boy;
  const pGirl = state.profiles.girl;

  const lines = [
    `ОТЧЁТ ДЛЯ ИИ-АНАЛИЗА — ${formatMonthLabel(state.currentMonth)}`,
    `Внешний доход: ${s.externalIncome.toFixed(2)} (${pBoy.firstName}: ${s.byActor.boy.income.toFixed(2)}, ${pGirl.firstName}: ${s.byActor.girl.income.toFixed(2)})`,
    `Расходы: ${s.expenses.toFixed(2)} (${pBoy.firstName}: ${s.byActor.boy.expense.toFixed(2)}, ${pGirl.firstName}: ${s.byActor.girl.expense.toFixed(2)})`,
    `Внутренние переводы: ${s.transfers.toFixed(2)}`,
    `Долги: дано ${s.debtGiven.toFixed(2)}, возвращено ${s.debtReturned.toFixed(2)}`,
    `Накопления: ${state.savings.current.toFixed(2)} / ${state.savings.target.toFixed(2)}`,
    '',
    'ПО КАТЕГОРИЯМ:',
    ...Object.entries(s.byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => `- ${k}: ${v.toFixed(2)}`),
    '',
    'ВСЕ ОПЕРАЦИИ ЗА МЕСЯЦ:',
    ...s.txs.map(t => {
      const sign = t.kind === 'income' ? '+' : '−';
      const who = state.profiles[t.actor].firstName;
      const extra = [t.mode, t.status, t.debtTarget ? `долг: ${t.debtTarget}` : '', t.note || ''].filter(Boolean).join(' | ');
      return `[${t.date} ${t.time || ''}] ${who}: ${sign}${t.amount.toFixed(2)} — ${t.category} (${extra})`;
    })
  ];

  document.getElementById('aiReportText').value = lines.join('');
  document.getElementById('reportModal').classList.add('open');
}

function render() {
  if (!isAccessAllowed) return;

  const profile = state.profiles[state.activeProfile];
  document.body.dataset.theme = state.activeProfile;
  document.getElementById('profileName').textContent = `${profile.firstName} ${profile.lastName}`.trim();
  document.getElementById('monthLabel').textContent = formatMonthLabel(state.currentMonth);

  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
  });

  const balances = computeBalances();
  const app = document.getElementById('app');

  if (state.activeTab === 'overview') app.innerHTML = renderOverview(balances);
  else if (state.activeTab === 'cart') app.innerHTML = renderCart();
  else if (state.activeTab === 'history') app.innerHTML = renderHistory();
  else if (state.activeTab === 'report') app.innerHTML = renderReport();
}

document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    state.activeTab = btn.dataset.tab;
    render();
  });
});

document.getElementById('prevMonth').addEventListener('click', () => shiftMonth(-1));
document.getElementById('nextMonth').addEventListener('click', () => shiftMonth(1));
document.getElementById('refreshBtn').addEventListener('click', () => {
  pullFromSheet(true);
});

document.getElementById('txCategory').addEventListener('change', onCategoryChange);
document.getElementById('txForm').addEventListener('submit', handleTxSubmit);

document.getElementById('overflowCancel').addEventListener('click', () => {
  closeModal('overflowModal');
  if (pendingOverflowResolver) pendingOverflowResolver(false);
});
document.getElementById('overflowConfirm').addEventListener('click', () => {
  closeModal('overflowModal');
  if (pendingOverflowResolver) pendingOverflowResolver(true);
});

document.getElementById('copyReportBtn').addEventListener('click', async () => {
  const text = document.getElementById('aiReportText').value;
  try {
    await navigator.clipboard.writeText(text);
    showToast('Отчёт скопирован');
  } catch {
    showToast('Выделите текст и скопируйте вручную');
  }
});

syncTelegramUser();
render();
pullFromSheet(false);
