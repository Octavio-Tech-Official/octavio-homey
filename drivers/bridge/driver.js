'use strict';

const OctavioDriver = require('../../lib/OctavioDriver');

class BridgeDriver extends OctavioDriver {
  async onInit() {
    this.homey.flow.getActionCard('set_preset').registerRunListener(async ({ device, preset }) => {
      await device.client.set('preset', preset);
    });
  }
}

module.exports = BridgeDriver;
