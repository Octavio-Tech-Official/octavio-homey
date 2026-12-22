# Octavio for Homey

Homey Pro app (SDK v3) for the Octavio Bridge and the Octavio StreamG2.

- Discovery over mDNS (`_octavio-ctrl._tcp`, one driver per model).
- Live state over the product's WebSocket `/v1/events`; commands over HTTP.
- Both products: power, volume, mute, play/pause, next/previous, now playing
  with album art.
- Bridge: input (`media_input`), preset, night mode, loudness, spatial mode,
  room calibration, optical input format; Flow action "Select preset" and
  trigger "The preset changed". The spatial algorithm (IRCAM or THX) and its
  Flow action appear once the product reports THX available.
- Device settings: maximum volume, volume on startup; on the Bridge, preset
  at startup and preset per input.
- Optional password (device setting), if a password was enabled in the
  Octavio app.

Development (Node 24 recommended):

```sh
npm install
npx homey app validate --level publish
node test/harness.js <product-ip>[:port] [bridge|streamg2]   # device logic against a product
npx homey app run                   # on a Homey Pro (needs homey login)
```

`README.txt` is the App Store description (plain text). The IP control
protocol is documented in
[PROTOCOL.md](https://github.com/Octavio-Tech-Official/octavio-pro-drivers/blob/main/PROTOCOL.md).

## License

MIT
