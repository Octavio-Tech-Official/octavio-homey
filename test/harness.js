// Runs lib/OctavioDevice.js under Node against a real product, with a stand-in
// for the Homey SDK.   node test/harness.js <device-ip>[:port] [bridge|streamg2] [--wait-thx]
// --wait-thx: waits up to 90 s for the spatial algorithm to appear (enable THX meanwhile).
const Module = require('module');
const [ip, port] = (process.argv[2] || '192.168.1.50').split(':');
const driverId = process.argv[3] || 'bridge';
const waitThx = process.argv.includes('--wait-thx');
const caps = {};
const capOptions = {};
const triggers = [];
class Device {
  constructor() { this.listeners = {}; this.settings = defaults(); this.available = null; }
  log(...a) { console.log('   [log]', ...a); }
  error(e) { console.log('   [error]', e && e.message); }
  hasCapability(c) { return DEVICE_CAPS.includes(c); }
  async addCapability(c) { if (!DEVICE_CAPS.includes(c)) DEVICE_CAPS.push(c); }
  getCapabilityValue(c) { return caps[c]; }
  getCapabilityOptions(c) { return capOptions[c] || {}; }
  async setCapabilityOptions(c, o) { capOptions[c] = o; }
  async setCapabilityValue(c, v) { caps[c] = v; }
  registerCapabilityListener(c, fn) { this.listeners[c] = fn; }
  getSetting(k) { return this.settings[k]; }
  getSettings() { return { ...this.settings }; }
  async setSettings(o) { Object.assign(this.settings, o); }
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
const manifest = require(`../drivers/${driverId}/driver.compose.json`);
// Starts without the newest capability, as a device paired with an older version.
const DEVICE_CAPS = manifest.capabilities.filter((c) => c !== 'octavio_input_format');
const SETTINGS = require(`../drivers/${driverId}/driver.settings.compose.json`);
function defaults() {
  const flat = SETTINGS.flatMap((s) => (s.type === 'group' ? s.children : [s]));
  return Object.fromEntries(flat.map((s) => [s.id, s.value]));
}
const OctavioClient = require('../lib/OctavioClient');
const connect = OctavioClient.prototype.connect;
OctavioClient.prototype.connect = function () { if (port) this.port = Number(port); return connect.call(this); };
const OctavioDevice = require('../lib/OctavioDevice');

(async () => {
  const d = new OctavioDevice();
  d.driver = { manifest };
  d.homey = { images: { createImage: async () => image }, __: (k) => k, setTimeout,
    flow: { getDeviceTriggerCard: () => ({ trigger: async (dev, tokens) => triggers.push(tokens) }) } };
  await d.onInit();
  await d.onDiscoveryAvailable({ id: 'x', address: ip });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const show = (label) => console.log(label.padEnd(24), JSON.stringify({ on: caps.onoff, vol: caps.volume_set, mute: caps.volume_mute,
    input: caps.media_input, preset: caps.octavio_preset, night: caps.octavio_night, avail: d.available }));
  await wait(1500); show('connected');
  const vol0 = caps.volume_set;
  const step = async (label, cap, v) => { await d.listeners[cap](v); await wait(1000); show(label); };
  const settings = async (label, changes) => {
    const newSettings = { ...d.getSettings(), ...changes };
    try {
      await d.onSettings({ oldSettings: d.getSettings(), newSettings, changedKeys: Object.keys(changes) });
      Object.assign(d.settings, changes);
    } catch (e) { console.log(`${label} refused:`.padEnd(24), e.message); }
    await wait(2000);
    const { token, ...rest } = d.settings;
    console.log(label.padEnd(24), JSON.stringify(rest));
  };
  console.log('capabilities:'.padEnd(24), DEVICE_CAPS.join(' '));
  console.log('input format:'.padEnd(24), caps.octavio_input_format);
  const settings0 = d.getSettings();
  await settings('max_volume 80', { max_volume: 80 });
  await settings('power-on volume 25', { power_on_volume_last: false, power_on_volume: 25 });
  await settings('keep previous volume', { power_on_volume_last: true });
  if (driverId === 'bridge') {
    await settings('boot preset 1', { boot_preset: '1' });
    await settings('optical -> preset 3', { auto_preset_spdif: '3' });
    await settings('RCA 1 -> preset 3', { auto_preset_aux1: '3' }); // optical goes back to none
    await step('power standby', 'onoff', false);
    await settings('boot preset 2 (standby)', { boot_preset: '2' });
    await step('power on', 'onoff', true);
  }
  const { token: _t, ...restore } = settings0;
  await settings('restore settings', restore);
  if (waitThx) {
    console.log('waiting for THX...');
    for (let i = 0; i < 90 && !DEVICE_CAPS.includes('octavio_spatial_algorithm'); i++) await wait(1000);
  }
  if (DEVICE_CAPS.includes('octavio_spatial_algorithm')) {
    console.log('algorithm:'.padEnd(24), caps.octavio_spatial_algorithm);
    await d.listeners.octavio_spatial_algorithm('thx'); await wait(1000);
    console.log('algorithm thx:'.padEnd(24), caps.octavio_spatial_algorithm);
    await d.listeners.octavio_spatial_algorithm('ircam'); await wait(1000);
    console.log('algorithm ircam:'.padEnd(24), caps.octavio_spatial_algorithm);
  } else {
    console.log('algorithm:'.padEnd(24), 'not offered');
  }
  if (driverId !== 'bridge') { d.onDeleted(); process.exit(0); }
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
