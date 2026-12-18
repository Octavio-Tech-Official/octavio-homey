'use strict';

const Homey = require('homey');

/** Pairing from mDNS discovery (_octavio-ctrl._tcp, filtered by model). */
class OctavioDriver extends Homey.Driver {
  async onPairListDevices() {
    const results = this.getDiscoveryStrategy().getDiscoveryResults();
    return Object.values(results).map((result) => ({
      // Instance name, e.g. "Living Room (e378)".
      name: result.name || result.host,
      data: { id: result.id },
    }));
  }
}

module.exports = OctavioDriver;
