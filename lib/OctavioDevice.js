'use strict';

const Homey = require('homey');
const OctavioClient = require('./OctavioClient');

const SWITCHES = {
  octavio_night: 'night',
  octavio_loudness: 'loudness',
  octavio_spatial: 'spatial',
  octavio_room_eq: 'room_eq',
};
const ALGORITHM = 'octavio_spatial_algorithm';
// Device-wide keys shown as device settings (power_on_volume has its own mapping).
const SETTING_KEYS = ['max_volume', 'boot_preset', 'auto_preset_spdif', 'auto_preset_aux1',
  'auto_preset_aux2', 'auto_preset_usbc', 'auto_preset_stream'];

/** Octavio Bridge or StreamG2; capabilities absent from a driver are skipped. */
class OctavioDevice extends Homey.Device {
  async onInit() {
    this.client = null;
    this.artworkUrl = null;
    this.albumArt = await this.homey.images.createImage();
    await this.setAlbumArtImage(this.albumArt).catch(this.error);
    // Devices paired with an older version get the capabilities added since.
    for (const cap of (this.driver && this.driver.manifest && this.driver.manifest.capabilities) || []) {
      if (!this.hasCapability(cap)) await this.addCapability(cap).catch(this.error);
    }

    this.listen('onoff', (v) => this.client.set('power', v ? 'on' : 'standby'));
    this.listen('volume_set', (v) => this.client.set('volume', Math.round(v * 100)));
    this.listen('volume_up', () => this.client.set('volume', 'up'));
    this.listen('volume_down', () => this.client.set('volume', 'down'));
    this.listen('volume_mute', (v) => this.client.set('mute', v ? 'on' : 'off'));
    this.listen('speaker_playing', (v) => this.client.set('playback', v ? 'play' : 'pause'));
    this.listen('speaker_next', () => this.client.set('playback', 'next'));
    this.listen('speaker_prev', () => this.client.set('playback', 'previous'));
    this.listen('media_input', (v) => {
      if (v === 'stream') throw new Error(this.homey.__('stream_not_selectable'));
      return this.client.set('source', v);
    });
    this.listen('octavio_preset', (v) => {
      if (v === 'custom') throw new Error(this.homey.__('preset_not_selectable'));
      return this.client.set('preset', v);
    });
    for (const [cap, key] of Object.entries(SWITCHES)) {
      this.listen(cap, (v) => this.client.set(key, v ? 'on' : 'off'));
    }
    this.listenAlgorithm();
  }

  listenAlgorithm() {
    this.listen(ALGORITHM, (v) => this.client.set('spatial_algorithm', v));
  }

  listen(capability, fn) {
    if (!this.hasCapability(capability)) return;
    this.registerCapabilityListener(capability, async (value) => {
      if (!this.client) throw new Error(this.homey.__('not_connected'));
      await fn(value);
    });
  }

  // Discovery: Homey finds the device by its mDNS id and gives its address.

  onDiscoveryResult(result) {
    return result.id === this.getData().id;
  }

  async onDiscoveryAvailable(result) {
    if (this.client) {
      this.client.reconnect({ address: result.address });
      return;
    }
    this.client = new OctavioClient({
      address: result.address,
      token: this.getSetting('token'),
      log: (m) => this.log(m),
      onState: (state, key) => this.applyState(state, key).catch(this.error),
      onInfo: () => this.updatePresetNames().catch(this.error),
      onConnected: () => this.setAvailable().catch(this.error),
      onDisconnected: () => this.setUnavailable(this.homey.__('not_connected')).catch(this.error),
    });
    this.client.connect();
  }

  onDiscoveryAddressChanged(result) {
    if (this.client) this.client.reconnect({ address: result.address });
  }

  onDiscoveryLastSeenChanged() {
    if (this.client && !this.client.ws) this.client.connect();
  }

  async onSettings({ newSettings, changedKeys }) {
    if (changedKeys.includes('token') && this.client) {
      this.client.reconnect({ token: newSettings.token });
    }
    const commands = SETTING_KEYS.filter((k) => changedKeys.includes(k)).map((k) => [k, newSettings[k]]);
    if (changedKeys.includes('power_on_volume_last') || changedKeys.includes('power_on_volume')) {
      commands.push(['power_on_volume', newSettings.power_on_volume_last ? 'last' : newSettings.power_on_volume]);
    }
    if (!commands.length) return;
    if (!this.client) throw new Error(this.homey.__('not_connected'));
    try {
      for (const [key, value] of commands) await this.client.set(key, value);
    } catch (err) {
      throw err.message.startsWith('standby') ? new Error(this.homey.__('standby')) : err;
    } finally {
      // The device may clear other auto presets (one input per preset): show what it kept.
      this.homey.setTimeout(() => this.syncSettings(this.client.state).catch(this.error), 1500);
    }
  }

  /** Device-wide settings read back from the product. */
  async syncSettings(s) {
    const want = {};
    for (const k of SETTING_KEYS) {
      if (s[k] !== undefined && s[k] !== null) want[k] = k === 'max_volume' ? s[k] : String(s[k]);
    }
    // "limit" (range set in the Octavio app) leaves the fixed volume as it was.
    if (s.power_on_volume !== undefined && s.power_on_volume !== null) {
      want.power_on_volume_last = s.power_on_volume === 'last';
      if (typeof s.power_on_volume === 'number') want.power_on_volume = s.power_on_volume;
    }
    const current = this.getSettings();
    const changed = Object.fromEntries(Object.entries(want).filter(([k, v]) => current[k] !== v));
    if (Object.keys(changed).length) await this.setSettings(changed);
  }

  /** The algorithm choice appears once THX can be selected, and then stays. */
  async updateAlgorithm(s) {
    if (s.thx_available === 'yes' && !this.hasCapability(ALGORITHM)) {
      this.addingAlgorithm = this.addingAlgorithm || this.addCapability(ALGORITHM)
        .then(() => this.listenAlgorithm())
        .finally(() => { this.addingAlgorithm = null; });
      await this.addingAlgorithm;
    }
    await this.update(ALGORITHM, s.spatial_algorithm);
  }

  onDeleted() {
    if (this.client) this.client.close();
  }

  async update(capability, value) {
    if (!this.hasCapability(capability) || value === undefined || value === null) return;
    if (this.getCapabilityValue(capability) !== value) {
      await this.setCapabilityValue(capability, value);
    }
  }

  /** Shows the preset names in the picker; only rewrites the options when they change. */
  async updatePresetNames() {
    if (!this.hasCapability('octavio_preset') || !this.client) return;
    const values = this.client.presets().map(({ id, name }) => ({ id, title: { en: name } }));
    values.push({ id: 'custom', title: { en: 'Modified settings', fr: 'Réglages modifiés' } });
    const names = (list) => JSON.stringify((list || []).map((v) => [v.id, v.title && (v.title.en || v.title)]));
    let current = null;
    try {
      current = this.getCapabilityOptions('octavio_preset').values;
    } catch {
      // No options set yet.
    }
    if (names(current) === names(values)) return;
    await this.setCapabilityOptions('octavio_preset', { values });
  }

  async applyState(s, key) {
    const on = (k) => (s[k] === undefined || s[k] === null ? null : s[k] === 'on');
    await this.update('onoff', on('power') === null ? null : s.power === 'on');
    if (typeof s.volume === 'number') await this.update('volume_set', s.volume / 100);
    await this.update('volume_mute', on('mute'));
    if (s.playback) await this.update('speaker_playing', s.playback === 'playing');
    await this.update('speaker_track', s.media_title || '');
    await this.update('speaker_artist', s.media_artist || '');
    await this.update('speaker_album', s.media_album || '');
    if (s.source) await this.update('media_input', s.source);
    await this.update('octavio_input_format', s.input_format);
    for (const [cap, k] of Object.entries(SWITCHES)) await this.update(cap, on(k));
    if (s.preset && this.hasCapability('octavio_preset')) {
      const before = this.getCapabilityValue('octavio_preset');
      await this.update('octavio_preset', s.preset);
      if (key === 'preset' && before !== s.preset && s.preset !== 'custom') {
        await this.homey.flow.getDeviceTriggerCard('octavio_preset_changed')
          .trigger(this, { preset: this.client.presetName(s.preset) })
          .catch(this.error);
      }
    }
    await this.updateArtwork(s.media_artwork || null);
    await this.updateAlgorithm(s);
    if (!key || key === 'power_on_volume' || SETTING_KEYS.includes(key)) await this.syncSettings(s);
  }

  async updateArtwork(url) {
    if (url === this.artworkUrl) return;
    this.artworkUrl = url;
    if (url && url.startsWith('https://')) {
      this.albumArt.setUrl(url);
    } else if (url) {
      this.albumArt.setStream(async (stream) => {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`artwork HTTP ${res.status}`);
        const { Readable } = require('stream');
        Readable.fromWeb(res.body).pipe(stream);
      });
    } else {
      this.albumArt.setUrl(null);
    }
    await this.albumArt.update().catch(this.error);
  }
}

module.exports = OctavioDevice;
