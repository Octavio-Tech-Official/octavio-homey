// Runs lib/OctavioDevice.js under Node against a real product, with a stand-in
// for the Homey SDK.   node test/harness.js <device-ip>
const Module = require('module');
const ip = process.argv[2] || '192.168.1.50';
const caps = {};
const capOptions = {};
const triggers = [];
class Device {
  constructor() { this.listeners = {}; this.settings = { token: '' }; this.available = null; }
  log(...a) { console.log('   [log]', ...a); }
  error(e) { console.log('   [error]', e && e.message); }
  hasCapability(c) { return DEVICE_CAPS.includes(c); }
  getCapabilityValue(c) { return caps[c]; }
  getCapabilityOptions(c) { return capOptions[c] || {}; }
  async setCapabilityOptions(c, o) { capOptions[c] = o; }
  async setCapabilityValue(c, v) { caps[c] = v; }
  registerCapabilityListener(c, fn) { this.listeners[c] = fn; }
  getSetting(k) { return this.settings[k]; }
  getData() { return { id: 'x' }; }
  async setAvailable() { this.available = true; }
  async setUnavailable(m) { this.available = false; }
  async setAlbumArtImage() {}
}
const image = { setUrl() {}, setStream() {}, async update() {} };
const homeyStub = { Device, Driver: class {}, App: class {} };
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) { return req === 'homey' ? 'homey' : origResolve.call(this, req, ...rest); };
require.cache.homey = { id: 'homey', filename: 'homey', loaded: true, exports: homeyStub };
const DEVICE_CAPS = require('../drivers/bridge/driver.compose.json').capabilities;
const OctavioDevice = require('../lib/OctavioDevice');

(async () => {
  const d = new OctavioDevice();
  d.homey = { images: { createImage: async () => image }, __: (k) => k,
    flow: { getDeviceTriggerCard: () => ({ trigger: async (dev, tokens) => triggers.push(tokens) }) } };
  await d.onInit();
  await d.onDiscoveryAvailable({ id: 'x', address: ip });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const show = (label) => console.log(label.padEnd(24), JSON.stringify({ on: caps.onoff, vol: caps.volume_set, mute: caps.volume_mute,
    input: caps.media_input, preset: caps.octavio_preset, night: caps.octavio_night, avail: d.available }));
  await wait(1500); show('connected');
  const vol0 = caps.volume_set;
  const step = async (label, cap, v) => { await d.listeners[cap](v); await wait(1000); show(label); };
  await step('volume_set 0.30', 'volume_set', 0.3);
  await step('volume_up', 'volume_up', true);
  await step('volume_mute true', 'volume_mute', true);
  await step('volume_mute false', 'volume_mute', false);
  await step('preset 1', 'octavio_preset', '1');
  await step('preset 2', 'octavio_preset', '2');
  await step('night on', 'octavio_night', true);
  await step('night off', 'octavio_night', false);
  await step('input aux1', 'media_input', 'aux1');
  await step('input aux2', 'media_input', 'aux2');
  try { await d.listeners.media_input('stream'); } catch (e) { console.log('stream refused:'.padEnd(24), e.message); }
  await step('restore volume', 'volume_set', vol0);
  console.log('preset triggers:', JSON.stringify(triggers));
  console.log('preset options:', JSON.stringify(capOptions.octavio_preset));
  d.onDeleted();
  process.exit(0);
})();
