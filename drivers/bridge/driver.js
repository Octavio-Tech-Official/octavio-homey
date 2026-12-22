'use strict';

const OctavioDriver = require('../../lib/OctavioDriver');

class BridgeDriver extends OctavioDriver {
  async onInit() {
    const card = this.homey.flow.getActionCard('set_preset');
    card.registerRunListener(async ({ device, preset }) => {
      if (!device.client) throw new Error(this.homey.__('not_connected'));
      // Flows saved with the former dropdown hold the id ("1"), newer ones the autocomplete item.
      const id = typeof preset === 'string' ? preset : preset && preset.id;
      await device.client.set('preset', id);
    });
    card.registerArgumentAutocompleteListener('preset', async (query, { device }) => {
      const presets = device && device.client
        ? device.client.presets()
        : ['1', '2', '3'].map((id) => ({ id, name: `Preset ${id}` }));
      const q = (query || '').trim().toLowerCase();
      return presets
        .filter(({ name }) => !q || name.toLowerCase().includes(q))
        .map(({ id, name }) => ({
          id,
          name,
          description: name === `Preset ${id}` ? undefined : `Preset ${id}`,
        }));
    });
    this.homey.flow.getActionCard('set_spatial_algorithm').registerRunListener(async ({ device, algorithm }) => {
      if (!device.client) throw new Error(this.homey.__('not_connected'));
      await device.client.set('spatial_algorithm', algorithm);
    });
  }
}

module.exports = BridgeDriver;
