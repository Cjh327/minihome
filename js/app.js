import { ROOMS, SCENES, ENERGY_MOCK } from './config.js';
import { SmartHomeStore } from './ha-bridge.js';
import { MiniHomeScene } from './scene3d.js';

const store = new SmartHomeStore();

const uiState = {
  activeNav: 'sandbox', // sandbox | lights | curtains | climates | energy
  selectedRoom: 'all',
  drawerTab: 'lights', // lights | curtains | climates | scenes
  drawerCollapsed: false,
  energyRange: '7d', // 7d | 30d | month
  modalOpen: false,
  modalTab: 'ipad', // ipad | ha
  isDraggingRange: false,
};

let scene3d = null;

function init() {
  renderRoomTabs();
  bindStaticControls();

  const canvasWrap = document.getElementById('canvas-wrap');
  const badgeWrap = document.getElementById('overlay-badges');
  scene3d = new MiniHomeScene(canvasWrap, badgeWrap, store, (roomId, fly = false) => {
    selectRoom(roomId, fly);
  });

  store.subscribe((reason) => {
    scene3d.syncFromStore(reason);
    syncTopAndHUD();
    if (!uiState.isDraggingRange) {
      renderDrawer();
      renderActiveDeck();
    }
  });

  syncTopAndHUD();
  renderDrawer();
  renderActiveDeck();
}

function selectRoom(roomId, fly = true) {
  uiState.selectedRoom = roomId;
  if (uiState.activeNav !== 'sandbox') {
    setActiveNav('sandbox');
  }
  renderRoomTabs();
  syncTopAndHUD();
  renderDrawer();
  if (fly && scene3d) {
    scene3d.flyToRoom(roomId);
  }
}

function setActiveNav(navId) {
  uiState.activeNav = navId;
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.nav === navId);
  });
  const deck = document.getElementById('deck-panel');
  if (navId === 'sandbox') {
    deck.classList.remove('is-visible');
    if (scene3d) scene3d.requestWake(25);
  } else {
    deck.classList.add('is-visible');
    renderActiveDeck();
  }
}

function renderRoomTabs() {
  const wrap = document.getElementById('room-tabs');
  wrap.innerHTML = ROOMS.map(
    (r) => `
      <button type="button" class="room-tab ${uiState.selectedRoom === r.id ? 'is-active' : ''}" data-room="${r.id}">
        ${r.name}
      </button>
    `
  ).join('');

  wrap.querySelectorAll('.room-tab').forEach((btn) => {
    btn.addEventListener('click', () => selectRoom(btn.dataset.room, true));
  });
}

function syncTopAndHUD() {
  const simSwitch = document.getElementById('sim-switch');
  simSwitch.classList.toggle('is-on', store.simMode);

  const simBanner = document.getElementById('sim-banner');
  if (store.simMode) {
    simBanner.innerHTML = `<strong>模拟数据</strong> <span>本地模拟 · 示例状态，操作不影响真实设备</span>`;
  } else {
    const statusMap = {
      connected: '<span style="color:#38d39f">● 已连接 Home Assistant 实时同步</span>',
      connecting: '<span style="color:#f5b864">● 正在连接 Home Assistant...</span>',
      error: `<span style="color:#ff7b72">● 未连接：${store.wsError || '请点右上角配置'}</span>`,
      idle: '<span>● 真实设备模式（待配置连接）</span>',
    };
    simBanner.innerHTML = `<strong>实机联动</strong> ${statusMap[store.wsStatus] || ''}`;
  }

  const roomObj = ROOMS.find((r) => r.id === uiState.selectedRoom) || ROOMS[1];
  const displayRoom = roomObj.id === 'all' ? ROOMS[1] : roomObj;
  const ac =
    store.climates.find((c) => c.room === displayRoom.id) || store.climates[0];
  const temp = ac ? ac.currentTemp.toFixed(1) : (displayRoom.baseTemp || 23.5).toFixed(1);
  const litCount = store.lights.filter((l) => l.on).length;
  const acCount = store.climates.filter((c) => c.on).length;

  document.getElementById('env-pills').innerHTML = `
    <span><b>${roomObj.name}</b></span>
    <span>🌡 <b>${temp}°C</b></span>
    <span>💧 ${displayRoom.humidity || 52}%</span>
    <span>💡 顶灯 <b>${litCount}/${store.lights.length}</b></span>
    <span>❄️ 空调 <b>${acCount}/${store.climates.length}</b></span>
  `;

  document.getElementById('dock-badges').classList.toggle('is-active', store.showBadges);
  const dayBtn = document.getElementById('dock-daymode');
  dayBtn.classList.toggle('is-active', store.dayMode);
  dayBtn.innerHTML = store.dayMode ? '☀️ 日间采光' : '🌙 夜景光影';
}

// 渲染右侧 3D 悬浮控制抽屉
function renderDrawer() {
  const drawer = document.getElementById('right-drawer');
  drawer.classList.toggle('is-collapsed', uiState.drawerCollapsed);
  document.querySelector('.stage')?.classList.toggle('drawer-closed', uiState.drawerCollapsed);
  scene3d?.setDrawerOpen(!uiState.drawerCollapsed);

  const roomObj = ROOMS.find((r) => r.id === uiState.selectedRoom) || ROOMS[0];
  document.getElementById('drawer-title').textContent =
    roomObj.id === 'all' ? '全屋控制' : `${roomObj.name}控制`;

  document.querySelectorAll('.subtab-btn').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.subtab === uiState.drawerTab);
  });

  const quickBar = document.getElementById('drawer-quickbar');
  const body = document.getElementById('drawer-body');

  if (uiState.drawerTab === 'lights') {
    const list =
      uiState.selectedRoom === 'all'
        ? store.lights
        : store.lights.filter((l) => l.room === uiState.selectedRoom);
    const onNum = list.filter((l) => l.on).length;

    quickBar.innerHTML = `
      <span class="quick-summary">${onNum}/${list.length} 盏顶灯已开</span>
      <div class="quick-actions">
        <button type="button" class="pill-btn" id="q-lights-on">全开</button>
        <button type="button" class="pill-btn" id="q-lights-off">全关</button>
      </div>
    `;
    quickBar.querySelector('#q-lights-on').onclick = () => {
      list.forEach((l) => store.toggleLight(l.id, true));
    };
    quickBar.querySelector('#q-lights-off').onclick = () => {
      list.forEach((l) => store.toggleLight(l.id, false));
    };

    body.innerHTML = list
      .map(
        (l) => `
        <div class="ctrl-row ${l.on ? 'is-active' : ''}">
          <div class="ctrl-row-top">
            <div class="ctrl-name-wrap">
              <span class="ctrl-name">💡 ${l.name}</span>
              <span class="ctrl-sub">${l.roomName} · ${l.on ? `亮度 ${l.brightness}%` : '已关闭'}</span>
            </div>
            <button type="button" class="ios-switch ${l.on ? 'is-on' : ''}" data-toggle-light="${l.id}"></button>
          </div>
          <div class="range-row">
            <input type="range" min="10" max="100" value="${l.brightness}" data-bright-light="${l.id}" />
            <span class="range-val">${l.brightness}%</span>
          </div>
        </div>
      `
      )
      .join('');

    bindLightControls(body);
  } else if (uiState.drawerTab === 'curtains') {
    quickBar.innerHTML = `
      <span class="quick-summary">主卧 & 南次卧 电动窗帘</span>
      <div class="quick-actions">
        <button type="button" class="pill-btn" id="q-curtain-open">全开</button>
        <button type="button" class="pill-btn" id="q-curtain-close">全关</button>
      </div>
    `;
    quickBar.querySelector('#q-curtain-open').onclick = () => {
      store.curtains.forEach((c) => store.setCurtainPosition(c.id, 100));
    };
    quickBar.querySelector('#q-curtain-close').onclick = () => {
      store.curtains.forEach((c) => store.setCurtainPosition(c.id, 0));
    };

    body.innerHTML = store.curtains
      .map(
        (c) => `
        <div class="ctrl-row ${c.position > 0 ? 'is-active' : ''}">
          <div class="ctrl-row-top">
            <div class="ctrl-name-wrap">
              <span class="ctrl-name">🪟 ${c.name}</span>
              <span class="ctrl-sub">${c.roomName} · 开合度 <b class="curtain-pct-txt">${c.position}%</b></span>
            </div>
            <div class="quick-actions">
              <button type="button" class="pill-btn" data-curtain-preset="${c.id}:100">开</button>
              <button type="button" class="pill-btn" data-curtain-preset="${c.id}:50">半</button>
              <button type="button" class="pill-btn" data-curtain-preset="${c.id}:0">关</button>
            </div>
          </div>
          <div class="range-row">
            <input type="range" min="0" max="100" value="${c.position}" data-curtain-range="${c.id}" />
            <span class="range-val">${c.position}%</span>
          </div>
        </div>
      `
      )
      .join('');

    bindCurtainControls(body);
  } else if (uiState.drawerTab === 'climates') {
    const onAC = store.climates.filter((a) => a.on).length;
    quickBar.innerHTML = `
      <span class="quick-summary">${onAC}/${store.climates.length} 台空调运行中</span>
      <div class="quick-actions">
        <button type="button" class="pill-btn" id="q-ac-cool">一键制冷</button>
        <button type="button" class="pill-btn" id="q-ac-off">全关</button>
      </div>
    `;
    quickBar.querySelector('#q-ac-cool').onclick = () => {
      store.climates.forEach((a) => store.updateClimate(a.id, { on: true, mode: 'cool' }));
    };
    quickBar.querySelector('#q-ac-off').onclick = () => {
      store.climates.forEach((a) => store.updateClimate(a.id, { on: false }));
    };

    body.innerHTML = store.climates
      .map((ac) => renderACControlCard(ac, 'ctrl-row'))
      .join('');

    bindACControls(body);
  } else if (uiState.drawerTab === 'scenes') {
    quickBar.innerHTML = `<span class="quick-summary">一键联动灯光 · 窗帘 · 空调</span>`;
    body.innerHTML = SCENES.map(
      (s) => `
      <button type="button" class="ctrl-row" style="text-align:left;cursor:pointer;" data-scene="${s.id}">
        <div class="ctrl-row-top">
          <span class="ctrl-name">${s.icon} ${s.name}</span>
          <span class="pill-btn">执行</span>
        </div>
        <span class="ctrl-sub">${s.desc}</span>
      </button>
    `
    ).join('');

    body.querySelectorAll('[data-scene]').forEach((btn) => {
      btn.addEventListener('click', () => store.applyScene(btn.dataset.scene));
    });
  }
}

function renderACControlCard(ac, cls = 'device-card') {
  const activeCls = ac.on ? (cls === 'ctrl-row' ? 'is-cool-active' : 'is-cool-on') : '';
  const modes = [
    { k: 'cool', t: '制冷' },
    { k: 'heat', t: '制热' },
    { k: 'dry', t: '除湿' },
    { k: 'fan_only', t: '送风' },
  ];
  return `
    <div class="${cls} ${activeCls}">
      <div class="ctrl-row-top">
        <div class="ctrl-name-wrap">
          <span class="ctrl-name">❄️ ${ac.name}</span>
          <span class="ctrl-sub">室温 ${ac.currentTemp.toFixed(1)}°C · ${ac.on ? '运行中' : '待机'}</span>
        </div>
        <button type="button" class="ios-switch is-cool ${ac.on ? 'is-on' : ''}" data-ac-toggle="${ac.id}"></button>
      </div>
      <div class="ac-inline-controls">
        <div class="temp-stepper">
          <button type="button" class="step-btn" data-ac-step="${ac.id}:-1">−</button>
          <span class="temp-num">${ac.targetTemp}°C</span>
          <button type="button" class="step-btn" data-ac-step="${ac.id}:1">＋</button>
        </div>
        <div class="mode-chips">
          ${modes
            .map(
              (m) => `
            <button type="button" class="mode-chip ${ac.on && ac.mode === m.k ? 'is-selected' : ''}" data-ac-mode="${ac.id}:${m.k}">
              ${m.t}
            </button>
          `
            )
            .join('')}
        </div>
      </div>
    </div>
  `;
}

function bindLightControls(root) {
  root.querySelectorAll('[data-toggle-light]').forEach((btn) => {
    btn.addEventListener('click', () => store.toggleLight(btn.dataset.toggleLight));
  });
  root.querySelectorAll('[data-bright-light]').forEach((inp) => {
    const valSpan = inp.parentElement.querySelector('.range-val');
    inp.addEventListener('pointerdown', () => {
      uiState.isDraggingRange = true;
    });
    inp.addEventListener('input', () => {
      if (valSpan) valSpan.textContent = `${inp.value}%`;
      store.setLightBrightness(inp.dataset.brightLight, inp.value);
    });
    const endDrag = () => {
      if (uiState.isDraggingRange) {
        uiState.isDraggingRange = false;
        renderDrawer();
        renderActiveDeck();
      }
    };
    inp.addEventListener('pointerup', endDrag);
    inp.addEventListener('change', endDrag);
  });
}

function bindCurtainControls(root) {
  root.querySelectorAll('[data-curtain-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [id, pos] = btn.dataset.curtainPreset.split(':');
      store.setCurtainPosition(id, Number(pos));
    });
  });
  root.querySelectorAll('[data-curtain-range]').forEach((inp) => {
    const valSpan = inp.parentElement.querySelector('.range-val');
    const pctTxt = inp.closest('.ctrl-row, .device-card')?.querySelector('.curtain-pct-txt');
    inp.addEventListener('pointerdown', () => {
      uiState.isDraggingRange = true;
    });
    inp.addEventListener('input', () => {
      if (valSpan) valSpan.textContent = `${inp.value}%`;
      if (pctTxt) pctTxt.textContent = `${inp.value}%`;
      store.setCurtainPosition(inp.dataset.curtainRange, inp.value);
    });
    const endDrag = () => {
      if (uiState.isDraggingRange) {
        uiState.isDraggingRange = false;
        renderDrawer();
        renderActiveDeck();
      }
    };
    inp.addEventListener('pointerup', endDrag);
    inp.addEventListener('change', endDrag);
  });
}

function bindACControls(root) {
  root.querySelectorAll('[data-ac-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ac = store.climates.find((x) => x.id === btn.dataset.acToggle);
      if (ac) store.updateClimate(ac.id, { on: !ac.on });
    });
  });
  root.querySelectorAll('[data-ac-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [id, delta] = btn.dataset.acStep.split(':');
      const ac = store.climates.find((x) => x.id === id);
      if (ac) store.updateClimate(ac.id, { on: true, targetTemp: ac.targetTemp + Number(delta) });
    });
  });
  root.querySelectorAll('[data-ac-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [id, mode] = btn.dataset.acMode.split(':');
      store.updateClimate(id, { on: true, mode });
    });
  });
}

// 渲染左侧切换的全屏功能子看板
function renderActiveDeck() {
  const deck = document.getElementById('deck-panel');
  if (uiState.activeNav === 'sandbox') return;

  if (uiState.activeNav === 'lights') {
    const litCount = store.lights.filter((l) => l.on).length;
    deck.innerHTML = `
      <div class="deck-head">
        <div>
          <div class="deck-note">保利智家 · HomePod 全屋照明回路</div>
          <h2>全屋顶灯照明（已开 ${litCount}/${store.lights.length}）</h2>
        </div>
        <div class="quick-actions">
          <button type="button" class="pill-btn" id="deck-all-on">全屋全开</button>
          <button type="button" class="pill-btn" id="deck-all-off">全屋全关</button>
        </div>
      </div>
      <div class="cards-grid">
        ${store.lights
          .map(
            (l) => `
          <div class="device-card ${l.on ? 'is-on' : ''}">
            <div class="ctrl-row-top">
              <div class="ctrl-name-wrap">
                <span class="ctrl-name">💡 ${l.name}</span>
                <span class="ctrl-sub">${l.roomName} · ${l.on ? `亮度 ${l.brightness}%` : '已关闭'}</span>
              </div>
              <button type="button" class="ios-switch ${l.on ? 'is-on' : ''}" data-toggle-light="${l.id}"></button>
            </div>
            <div class="range-row">
              <input type="range" min="10" max="100" value="${l.brightness}" data-bright-light="${l.id}" />
              <span class="range-val">${l.brightness}%</span>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `;
    deck.querySelector('#deck-all-on').onclick = () => store.setAllLights(true);
    deck.querySelector('#deck-all-off').onclick = () => store.setAllLights(false);
    bindLightControls(deck);
  } else if (uiState.activeNav === 'curtains') {
    deck.innerHTML = `
      <div class="deck-head">
        <div>
          <div class="deck-note">双轨静音电机 · 支持百分比开合</div>
          <h2>电动窗帘遮阳控制</h2>
        </div>
        <div class="quick-actions">
          <button type="button" class="pill-btn" id="deck-c-open">全部拉开</button>
          <button type="button" class="pill-btn" id="deck-c-close">全部合拢</button>
        </div>
      </div>
      <div class="cards-grid" style="grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));">
        ${store.curtains
          .map(
            (c) => `
          <div class="device-card ${c.position > 0 ? 'is-on' : ''}">
            <div class="ctrl-row-top">
              <div class="ctrl-name-wrap">
                <span class="ctrl-name" style="font-size:15px;">🪟 ${c.name}</span>
                <span class="ctrl-sub">${c.roomName} · 当前开合 <b class="curtain-pct-txt">${c.position}%</b></span>
              </div>
              <div class="quick-actions">
                <button type="button" class="pill-btn" data-curtain-preset="${c.id}:100">全开</button>
                <button type="button" class="pill-btn" data-curtain-preset="${c.id}:50">50%</button>
                <button type="button" class="pill-btn" data-curtain-preset="${c.id}:0">全关</button>
              </div>
            </div>
            <div class="range-row">
              <input type="range" min="0" max="100" value="${c.position}" data-curtain-range="${c.id}" />
              <span class="range-val">${c.position}%</span>
            </div>
            <div class="ctrl-sub">提示：切回左侧「全景」可在 3D 沙盘实时观看窗帘双开滑动动画</div>
          </div>
        `
          )
          .join('')}
      </div>
    `;
    deck.querySelector('#deck-c-open').onclick = () =>
      store.curtains.forEach((c) => store.setCurtainPosition(c.id, 100));
    deck.querySelector('#deck-c-close').onclick = () =>
      store.curtains.forEach((c) => store.setCurtainPosition(c.id, 0));
    bindCurtainControls(deck);
  } else if (uiState.activeNav === 'climates') {
    deck.innerHTML = `
      <div class="deck-head">
        <div>
          <div class="deck-note">保利智家交付 · 全屋分房中央空调</div>
          <h2>全屋温湿度与空调控制</h2>
        </div>
        <div class="quick-actions">
          <button type="button" class="pill-btn" id="deck-ac-24">全屋 24°C 制冷</button>
          <button type="button" class="pill-btn" id="deck-ac-off">全屋关空调</button>
        </div>
      </div>
      <div class="cards-grid" style="grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));">
        ${store.climates.map((ac) => renderACControlCard(ac, 'device-card')).join('')}
      </div>
    `;
    deck.querySelector('#deck-ac-24').onclick = () =>
      store.climates.forEach((a) => store.updateClimate(a.id, { on: true, mode: 'cool', targetTemp: 24 }));
    deck.querySelector('#deck-ac-off').onclick = () =>
      store.climates.forEach((a) => store.updateClimate(a.id, { on: false }));
    bindACControls(deck);
  } else if (uiState.activeNav === 'energy') {
    renderEnergyDeck(deck);
  }
}

// 1:1 复刻原视频国家电网全屋用电看板
function renderEnergyDeck(deck) {
  const data = ENERGY_MOCK;
  const series = data.trends[uiState.energyRange] || data.trends['7d'];
  const maxVal = Math.max(...series.map((x) => x.kwh), 1);

  // 计算环形图 stroke-dasharray
  const r = 52;
  const circum = 2 * Math.PI * r;
  let offsetAcc = 0;
  const circlesSvg = data.tiers
    .map((t) => {
      const seg = (t.pct / 100) * circum;
      const dash = `${seg.toFixed(1)} ${(circum - seg).toFixed(1)}`;
      const off = -offsetAcc;
      offsetAcc += seg;
      return `<circle cx="68" cy="68" r="${r}" fill="none" stroke="${t.color}" stroke-width="14" stroke-dasharray="${dash}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 68 68)" />`;
    })
    .join('');

  deck.innerHTML = `
    <div class="deck-head">
      <div>
        <div class="deck-note">${store.simMode ? '模拟数据 · 本地模拟示例数据，操作不影响设备' : '国家电网 · 户号数据同步'}</div>
        <h2>全屋用电</h2>
      </div>
      <div class="deck-note">国家电网 · 日报至 ${data.latestDate}</div>
    </div>

    <div class="energy-kpis">
      <div class="kpi-card is-primary">
        <span class="kpi-label">本月累计</span>
        <div class="kpi-value">${data.monthTotalKwh}<span class="kpi-unit">kWh</span></div>
        <span class="kpi-foot">阶梯第 1 档 · 用电健康</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">最近一日</span>
        <div class="kpi-value">${data.latestDayKwh}<span class="kpi-unit">kWh</span></div>
        <span class="kpi-foot">${data.latestDate}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">当前应交</span>
        <div class="kpi-value">¥ ${data.currentBillYuan.toFixed(2)}</div>
        <span class="kpi-foot">国网预估应交金额</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">最近结算</span>
        <div class="kpi-value">¥ ${data.lastMonthBillYuan.toFixed(2)}</div>
        <span class="kpi-foot">${data.lastMonthLabel}</span>
      </div>
    </div>

    <div class="energy-charts">
      <div class="chart-card">
        <div class="chart-card-head">
          <div>
            <div style="font-size:14px;font-weight:600;">用电趋势</div>
            <div class="kpi-foot">${data.latestDate} · ${data.latestDayKwh} kWh</div>
          </div>
          <div class="mode-chips">
            <button type="button" class="mode-chip ${uiState.energyRange === '7d' ? 'is-selected' : ''}" data-erange="7d">7日</button>
            <button type="button" class="mode-chip ${uiState.energyRange === '30d' ? 'is-selected' : ''}" data-erange="30d">30日</button>
            <button type="button" class="mode-chip ${uiState.energyRange === 'month' ? 'is-selected' : ''}" data-erange="month">月度</button>
          </div>
        </div>
        <div class="bar-chart">
          ${series
            .map((item) => {
              const hPct = Math.max(12, Math.round((item.kwh / maxVal) * 100));
              return `
                <div class="bar-col">
                  <span style="font-size:10.5px;color:var(--text-secondary);">${item.kwh}</span>
                  <div class="bar-fill ${item.highlight ? 'is-highlight' : ''}" style="height:${hPct}%;"></div>
                  <span class="bar-lbl">${item.label}</span>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>

      <div class="chart-card">
        <div class="chart-card-head">
          <div style="font-size:14px;font-weight:600;">分时用电</div>
          <span class="kpi-foot">峰谷分时电价</span>
        </div>
        <div class="donut-wrap">
          <svg width="136" height="136" viewBox="0 0 136 136">
            <circle cx="68" cy="68" r="${r}" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="14" />
            ${circlesSvg}
            <text x="68" y="64" text-anchor="middle" fill="#eef2f8" font-size="20" font-weight="700">31%</text>
            <text x="68" y="82" text-anchor="middle" fill="#98a4b8" font-size="10.5">谷段占比</text>
          </svg>
          <div class="tier-list">
            ${data.tiers
              .map(
                (t) => `
              <div class="tier-row">
                <span><i class="tier-dot" style="background:${t.color}"></i>${t.name}</span>
                <span><b>${t.kwh} kWh</b> · ${t.pct}%</span>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      </div>
    </div>
  `;

  deck.querySelectorAll('[data-erange]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.energyRange = btn.dataset.erange;
      renderEnergyDeck(deck);
    });
  });
}

// 设置与 iPad 上墙弹窗
function openModal(tab = 'ipad') {
  uiState.modalOpen = true;
  uiState.modalTab = tab;
  document.getElementById('modal-backdrop').classList.add('is-open');
  renderModalBody();
}

function closeModal() {
  uiState.modalOpen = false;
  document.getElementById('modal-backdrop').classList.remove('is-open');
}

function renderModalBody() {
  const body = document.getElementById('modal-body');
  document.querySelectorAll('[data-modal-tab]').forEach((b) => {
    b.classList.toggle('is-selected', b.dataset.modalTab === uiState.modalTab);
  });

  if (uiState.modalTab === 'ipad') {
    body.innerHTML = `
      <div class="device-card">
        <div class="ctrl-name" style="color:var(--amber);">第一步：把 MiniHome 变成全屏原生级 App（去地址栏）</div>
        <div class="ctrl-sub" style="font-size:12.5px;line-height:1.65;">
          1. 用你的 <b>2018 款 iPad</b> 和 <b>iPad mini</b> 自带的 <b>Safari 浏览器</b> 打开本页面；<br/>
          2. 点击 Safari 右上角「<b>分享图标 📤</b>」→ 下滑点击「<b>添加到主屏幕</b>」；<br/>
          3. 从桌面点开黄黑立方体 <b>MiniHome</b> 图标，即可以 100% 无边框全屏运行！
        </div>
      </div>
      <div class="device-card">
        <div class="ctrl-name" style="color:var(--cyan);">第二步：2018 款 iPad 挂墙常亮 & 省电防发烫说明</div>
        <div class="ctrl-sub" style="font-size:12.5px;line-height:1.65;">
          • <b>硬件级冷静优化</b>：页面已内置帧率自适应引擎，手指操作或开关灯动画时满帧丝滑，静止 1.5 秒自动进入零功耗待机，2018 款 iPad 常亮一整天也不发烫。<br/>
          • <b>防误触锁定</b>：在 iPad「设置 → 辅助功能 → 引导式访问」开启后，连按三次 Home 键即可锁定在 MiniHome 界面当专职墙面中控屏。
        </div>
      </div>
    `;
  } else {
    const allEntities = [
      ...store.lights.map((x) => ({ id: x.id, label: `💡 ${x.name}` })),
      ...store.curtains.map((x) => ({ id: x.id, label: `🪟 ${x.name}` })),
      ...store.climates.map((x) => ({ id: x.id, label: `❄️ ${x.name}` })),
    ];
    body.innerHTML = `
      <div class="ctrl-sub" style="font-size:12px;">
        后续添置百元级 Home Assistant 常开小盒子接管「保利智家」网关（并桥接回 HomePod 保留 Siri 控制）后，在此填入地址与长期访问令牌，关闭右上角「本地模拟」即可全屋实机双向联动：
      </div>
      <div class="field-group">
        <label>Home Assistant 地址（WebSocket 或 HTTP 地址）</label>
        <input id="ha-url-inp" type="text" class="field-input" value="${store.haConfig.url}" placeholder="ws://homeassistant.local:8123/api/websocket" />
      </div>
      <div class="field-group">
        <label>长期访问令牌（Long-Lived Access Token）</label>
        <input id="ha-token-inp" type="password" class="field-input" value="${store.haConfig.token}" placeholder="在 HA 个人资料底部创建令牌粘贴至此" />
      </div>
      <details style="background:rgba(255,255,255,0.03);padding:10px 12px;border-radius:10px;border:1px solid var(--border-subtle);">
        <summary style="cursor:pointer;font-size:12.5px;color:var(--amber);">高级：自定义实体 ID 映射（可选，不填默认使用标准 ID）</summary>
        <div class="entity-map-grid" style="margin-top:10px;">
          ${allEntities
            .map(
              (e) => `
            <span style="font-size:12px;color:var(--text-secondary);">${e.label}</span>
            <input type="text" class="field-input" data-emap="${e.id}" value="${store.haConfig.entityMap?.[e.id] || ''}" placeholder="${e.id}" />
          `
            )
            .join('')}
        </div>
      </details>
      <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:4px;">
        <button type="button" class="pill-btn" id="ha-save-only">保存配置</button>
        <button type="button" class="primary-btn" id="ha-save-connect">保存并切换实机连接</button>
      </div>
    `;

    const collectCfg = () => {
      const entityMap = {};
      body.querySelectorAll('[data-emap]').forEach((inp) => {
        if (inp.value.trim()) entityMap[inp.dataset.emap] = inp.value.trim();
      });
      return {
        url: body.querySelector('#ha-url-inp').value,
        token: body.querySelector('#ha-token-inp').value,
        entityMap,
      };
    };

    body.querySelector('#ha-save-only').onclick = () => {
      store.saveHAConfig(collectCfg());
      closeModal();
    };
    body.querySelector('#ha-save-connect').onclick = () => {
      store.saveHAConfig(collectCfg());
      store.setSimMode(false);
      closeModal();
    };
  }
}

function bindStaticControls() {
  // 左侧系统导航栏
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => setActiveNav(btn.dataset.nav));
  });

  // 右上角本地模拟拨杆
  document.getElementById('sim-switch-wrap').addEventListener('click', () => {
    const next = !store.simMode;
    store.setSimMode(next);
    if (!next && !store.haConfig.token) {
      openModal('ha');
    }
  });

  // 右上角设置按钮
  document.getElementById('open-settings-btn').addEventListener('click', () => openModal('ipad'));
  document.getElementById('modal-close-btn').addEventListener('click', closeModal);
  document.getElementById('modal-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  document.querySelectorAll('[data-modal-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.modalTab = btn.dataset.modalTab;
      renderModalBody();
    });
  });

  // 右侧抽屉折叠与展开 + 子标签
  document.getElementById('drawer-collapse-btn').addEventListener('click', () => {
    uiState.drawerCollapsed = true;
    renderDrawer();
  });
  document.getElementById('drawer-reopen-btn').addEventListener('click', () => {
    uiState.drawerCollapsed = false;
    renderDrawer();
  });
  document.querySelectorAll('.subtab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.drawerTab = btn.dataset.subtab;
      renderDrawer();
    });
  });

  // 底部 3D 工具条
  document.getElementById('dock-reset').addEventListener('click', () => selectRoom('all', true));
  document.getElementById('dock-topdown').addEventListener('click', () => scene3d?.setTopDownView());
  document.getElementById('dock-zoom-in').addEventListener('click', () => scene3d?.zoomBy(0.84));
  document.getElementById('dock-zoom-out').addEventListener('click', () => scene3d?.zoomBy(1.18));
  document.getElementById('dock-badges').addEventListener('click', () => {
    store.setShowBadges(!store.showBadges);
  });
  document.getElementById('dock-daymode').addEventListener('click', () => {
    store.setDayMode(!store.dayMode);
  });
}

window.addEventListener('DOMContentLoaded', init);
