import { INITIAL_LIGHTS, INITIAL_CURTAINS, INITIAL_CLIMATES, SCENES } from './config.js';

const STORAGE_KEY = 'minihome_02_state_v1';
const HA_CONFIG_KEY = 'minihome_02_ha_cfg_v1';

function safeLoad(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function safeSave(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore private mode quota errors
  }
}

export class SmartHomeStore {
  constructor() {
    const saved = safeLoad(STORAGE_KEY, null);
    this.lights = INITIAL_LIGHTS.map((item) => {
      const s = saved?.lights?.find((x) => x.id === item.id);
      return s ? { ...item, on: !!s.on, brightness: s.brightness ?? item.brightness } : { ...item };
    });
    this.curtains = INITIAL_CURTAINS.map((item) => {
      const s = saved?.curtains?.find((x) => x.id === item.id);
      return s ? { ...item, position: Number(s.position ?? item.position) } : { ...item };
    });
    this.climates = INITIAL_CLIMATES.map((item) => {
      const s = saved?.climates?.find((x) => x.id === item.id);
      return s
        ? {
            ...item,
            on: !!s.on,
            mode: s.mode || item.mode,
            targetTemp: Number(s.targetTemp ?? item.targetTemp),
            currentTemp: Number(s.currentTemp ?? item.currentTemp),
            fan: s.fan || item.fan,
          }
        : { ...item };
    });

    this.simMode = saved?.simMode !== undefined ? !!saved.simMode : true;
    this.dayMode = saved?.dayMode !== undefined ? !!saved.dayMode : false; // 默认暗色夜景模式（最显灯光质感）
    this.showBadges = saved?.showBadges !== undefined ? !!saved.showBadges : true;

    this.haConfig = safeLoad(HA_CONFIG_KEY, {
      url: 'ws://homeassistant.local:8123/api/websocket',
      token: '',
      entityMap: {},
    });

    this.ws = null;
    this.wsStatus = 'idle'; // idle | connecting | connected | error
    this.wsError = '';
    this.msgId = 1;
    this.listeners = new Set();

    // 模拟环境下室内温度随空调目标温度缓慢自然趋近
    this._simTimer = setInterval(() => {
      if (!this.simMode) return;
      let changed = false;
      for (const ac of this.climates) {
        const goal = ac.on ? ac.targetTemp : 25.2;
        const diff = goal - ac.currentTemp;
        if (Math.abs(diff) > 0.12) {
          ac.currentTemp = Number((ac.currentTemp + Math.sign(diff) * 0.1).toFixed(1));
          changed = true;
        }
      }
      if (changed) this._emit('climate');
    }, 6000);

    if (!this.simMode && this.haConfig.token) {
      this.connectHA();
    }
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _persist() {
    safeSave(STORAGE_KEY, {
      simMode: this.simMode,
      dayMode: this.dayMode,
      showBadges: this.showBadges,
      lights: this.lights.map(({ id, on, brightness }) => ({ id, on, brightness })),
      curtains: this.curtains.map(({ id, position }) => ({ id, position })),
      climates: this.climates.map(({ id, on, mode, targetTemp, currentTemp, fan }) => ({
        id,
        on,
        mode,
        targetTemp,
        currentTemp,
        fan,
      })),
    });
  }

  _emit(reason = 'update') {
    this._persist();
    for (const fn of this.listeners) {
      fn(reason, this);
    }
  }

  resolveEntityId(internalId) {
    const custom = this.haConfig.entityMap?.[internalId]?.trim();
    return custom || internalId;
  }

  findInternalByHAEntity(haEntityId) {
    for (const [internalId, mapped] of Object.entries(this.haConfig.entityMap || {})) {
      if (mapped && mapped.trim() === haEntityId) return internalId;
    }
    return haEntityId;
  }

  setSimMode(enabled) {
    this.simMode = !!enabled;
    if (this.simMode) {
      this.disconnectHA();
    } else if (this.haConfig.token) {
      this.connectHA();
    }
    this._emit('mode');
  }

  setDayMode(isDay) {
    this.dayMode = !!isDay;
    this._emit('dayMode');
  }

  setShowBadges(show) {
    this.showBadges = !!show;
    this._emit('badges');
  }

  toggleLight(id, forceState) {
    const light = this.lights.find((l) => l.id === id);
    if (!light) return;
    light.on = forceState !== undefined ? !!forceState : !light.on;
    this._emit('light');

    if (!this.simMode) {
      this._callHAService('light', light.on ? 'turn_on' : 'turn_off', {
        entity_id: this.resolveEntityId(id),
      });
    }
  }

  setLightBrightness(id, brightness) {
    const light = this.lights.find((l) => l.id === id);
    if (!light) return;
    const val = Math.max(5, Math.min(100, Math.round(Number(brightness))));
    light.brightness = val;
    light.on = val > 0;
    this._emit('light');

    if (!this.simMode) {
      this._callHAService('light', 'turn_on', {
        entity_id: this.resolveEntityId(id),
        brightness_pct: val,
      });
    }
  }

  setAllLights(on) {
    for (const l of this.lights) {
      l.on = !!on;
      if (!this.simMode) {
        this._callHAService('light', l.on ? 'turn_on' : 'turn_off', {
          entity_id: this.resolveEntityId(l.id),
        });
      }
    }
    this._emit('light');
  }

  setCurtainPosition(id, position) {
    const c = this.curtains.find((x) => x.id === id);
    if (!c) return;
    const pos = Math.max(0, Math.min(100, Math.round(Number(position))));
    c.position = pos;
    this._emit('curtain');

    if (!this.simMode) {
      this._callHAService('cover', 'set_cover_position', {
        entity_id: this.resolveEntityId(id),
        position: pos,
      });
    }
  }

  updateClimate(id, patch) {
    const ac = this.climates.find((x) => x.id === id);
    if (!ac) return;
    if (patch.on !== undefined) ac.on = !!patch.on;
    if (patch.mode !== undefined) ac.mode = patch.mode;
    if (patch.targetTemp !== undefined) {
      ac.targetTemp = Math.max(16, Math.min(30, Number(patch.targetTemp)));
    }
    if (patch.fan !== undefined) ac.fan = patch.fan;
    this._emit('climate');

    if (!this.simMode) {
      const entityId = this.resolveEntityId(id);
      if (patch.on === false) {
        this._callHAService('climate', 'set_hvac_mode', {
          entity_id: entityId,
          hvac_mode: 'off',
        });
      } else {
        if (patch.on === true || patch.mode !== undefined) {
          this._callHAService('climate', 'set_hvac_mode', {
            entity_id: entityId,
            hvac_mode: ac.mode,
          });
        }
        if (patch.targetTemp !== undefined) {
          this._callHAService('climate', 'set_temperature', {
            entity_id: entityId,
            temperature: ac.targetTemp,
          });
        }
      }
    }
  }

  applyScene(sceneId) {
    const scene = SCENES.find((s) => s.id === sceneId);
    if (!scene) return;
    const { lights, curtains, climates } = scene.apply;
    if (lights) {
      for (const [id, on] of Object.entries(lights)) {
        this.toggleLight(id, on);
      }
    }
    if (curtains) {
      for (const [id, pos] of Object.entries(curtains)) {
        this.setCurtainPosition(id, pos);
      }
    }
    if (climates) {
      for (const [id, patch] of Object.entries(climates)) {
        this.updateClimate(id, patch);
      }
    }
    this._emit('scene');
  }

  saveHAConfig(cfg) {
    this.haConfig = {
      url: (cfg.url || '').trim(),
      token: (cfg.token || '').trim(),
      entityMap: cfg.entityMap || {},
    };
    safeSave(HA_CONFIG_KEY, this.haConfig);
    if (!this.simMode && this.haConfig.token) {
      this.connectHA();
    } else {
      this._emit('ha');
    }
  }

  disconnectHA() {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.wsStatus = 'idle';
    this.wsError = '';
  }

  connectHA() {
    this.disconnectHA();
    if (!this.haConfig.url || !this.haConfig.token) {
      this.wsStatus = 'error';
      this.wsError = '请先填写 Home Assistant 地址与访问令牌';
      this._emit('ha');
      return;
    }

    let wsUrl = this.haConfig.url;
    if (wsUrl.startsWith('http://')) wsUrl = 'ws://' + wsUrl.slice(7);
    if (wsUrl.startsWith('https://')) wsUrl = 'wss://' + wsUrl.slice(8);
    if (!wsUrl.endsWith('/api/websocket')) {
      wsUrl = wsUrl.replace(/\/+$/, '') + '/api/websocket';
    }

    this.wsStatus = 'connecting';
    this.wsError = '';
    this._emit('ha');

    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onmessage = (evt) => {
        let msg;
        try {
          msg = JSON.parse(evt.data);
        } catch {
          return;
        }
        if (msg.type === 'auth_required') {
          ws.send(JSON.stringify({ type: 'auth', access_token: this.haConfig.token }));
        } else if (msg.type === 'auth_ok') {
          this.wsStatus = 'connected';
          this.wsError = '';
          this._sendWS({ type: 'get_states' });
          this._sendWS({ type: 'subscribe_events', event_type: 'state_changed' });
          this._emit('ha');
        } else if (msg.type === 'auth_invalid') {
          this.wsStatus = 'error';
          this.wsError = '令牌无效，请检查 Home Assistant 长期访问令牌';
          this._emit('ha');
        } else if (msg.type === 'result' && Array.isArray(msg.result)) {
          for (const st of msg.result) {
            this._ingestHAState(st);
          }
          this._emit('ha_sync');
        } else if (msg.type === 'event' && msg.event?.data?.new_state) {
          this._ingestHAState(msg.event.data.new_state);
          this._emit('ha_sync');
        }
      };

      ws.onerror = () => {
        this.wsStatus = 'error';
        this.wsError = '无法连接局域网 Home Assistant（若在 HTTPS 页面访问局域网 ws://，请下载单文件版放入 HA /local 目录打开）';
        this._emit('ha');
      };

      ws.onclose = () => {
        if (this.ws === ws && this.wsStatus === 'connected') {
          this.wsStatus = 'error';
          this.wsError = '连接已断开';
          this._emit('ha');
        }
      };
    } catch (err) {
      this.wsStatus = 'error';
      this.wsError = err?.message || 'WebSocket 初始化失败';
      this._emit('ha');
    }
  }

  _sendWS(payload) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ id: this.msgId++, ...payload }));
  }

  _callHAService(domain, service, serviceData) {
    this._sendWS({
      type: 'call_service',
      domain,
      service,
      service_data: serviceData,
    });
  }

  _ingestHAState(st) {
    if (!st || !st.entity_id) return;
    const internalId = this.findInternalByHAEntity(st.entity_id);

    const light = this.lights.find((x) => x.id === internalId);
    if (light) {
      light.on = st.state === 'on';
      if (st.attributes?.brightness !== undefined) {
        light.brightness = Math.round((Number(st.attributes.brightness) / 255) * 100);
      }
      return;
    }

    const curtain = this.curtains.find((x) => x.id === internalId);
    if (curtain) {
      if (st.attributes?.current_position !== undefined) {
        curtain.position = Number(st.attributes.current_position);
      } else {
        curtain.position = st.state === 'open' ? 100 : 0;
      }
      return;
    }

    const ac = this.climates.find((x) => x.id === internalId);
    if (ac) {
      ac.on = st.state !== 'off' && st.state !== 'unavailable';
      if (ac.on && ['cool', 'heat', 'dry', 'fan_only'].includes(st.state)) {
        ac.mode = st.state;
      }
      if (st.attributes?.temperature !== undefined) {
        ac.targetTemp = Number(st.attributes.temperature);
      }
      if (st.attributes?.current_temperature !== undefined) {
        ac.currentTemp = Number(st.attributes.current_temperature);
      }
    }
  }
}
