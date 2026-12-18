'use strict';

/**
 * Client for the Octavio IP control API (PROTOCOL.md of the device service):
 * HTTP on port 8091, live state over the WebSocket /v1/events.
 */
const WS = globalThis.WebSocket || require('ws');

const PORT = 8091;
const RETRY_MAX_MS = 60000;

class OctavioClient {
  constructor({ address, token, onState, onConnected, onDisconnected, log }) {
    this.address = address;
    this.token = token || '';
    this.onState = onState;
    this.onConnected = onConnected;
    this.onDisconnected = onDisconnected;
    this.log = log || (() => {});
    this.state = {};
    this.info = null;
    this.ws = null;
    this.retryMs = 2000;
    this.retryTimer = null;
    this.closed = false;
  }

  get base() {
    return `http://${this.address}:${PORT}/v1`;
  }

  headers() {
    return this.token ? { Authorization: `Bearer ${this.token}` } : {};
  }

  async request(method, path, body) {
    const res = await fetch(this.base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...this.headers() },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => ({}));
    if (data && data.ok === false) {
      const err = data.error || {};
      throw new Error(`${err.code || 'failed'}: ${err.message || res.status}`);
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return data;
  }

  /** Send a command; the event stream confirms the change. */
  async set(key, value) {
    await this.request('PUT', `/${key}`, { value: String(value) });
  }

  connect() {
    this.closed = false;
    clearTimeout(this.retryTimer);
    this.request('GET', '/info')
      .then((info) => {
        this.info = info;
        this.openStream();
      })
      .catch((err) => this.scheduleRetry(err));
  }

  openStream() {
    if (this.closed) return;
    const url = `ws://${this.address}:${PORT}/v1/events${this.token ? `?token=${encodeURIComponent(this.token)}` : ''}`;
    const ws = new WS(url);
    this.ws = ws;
    let connected = false;
    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(typeof event.data === 'string' ? event.data : event.data.toString());
      } catch {
        return;
      }
      if (msg.state) {
        this.state = { ...msg.state };
        if (!connected) {
          connected = true;
          this.retryMs = 2000;
          this.onConnected && this.onConnected();
        }
        this.onState && this.onState(this.state, null);
      } else if (msg.key) {
        this.state[msg.key] = msg.value;
        this.onState && this.onState(this.state, msg.key);
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (connected) this.onDisconnected && this.onDisconnected();
      this.scheduleRetry(new Error('event stream closed'));
    };
    ws.onerror = () => {};
  }

  scheduleRetry(err) {
    if (this.closed) return;
    this.log(`Octavio ${this.address}: ${err.message}, retry in ${this.retryMs / 1000} s`);
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.connect(), this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, RETRY_MAX_MS);
  }

  /** New address or token: reconnect. */
  reconnect({ address, token } = {}) {
    if (address) this.address = address;
    if (token !== undefined) this.token = token;
    this.close();
    this.connect();
  }

  close() {
    this.closed = true;
    clearTimeout(this.retryTimer);
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      ws.close();
    }
  }

  presetName(id) {
    const preset = ((this.info && this.info.presets) || []).find((p) => p.id === id);
    return (preset && preset.name) || `Preset ${id}`;
  }
}

module.exports = OctavioClient;
