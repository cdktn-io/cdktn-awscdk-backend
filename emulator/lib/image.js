/**
 * Which emulator image a run uses, and which real-types list applies to it.
 *   T1_EMULATOR=stock (default)  the pinned image (emulator-image.env EMULATOR_IMAGE), real-types.json
 *   T1_EMULATOR=cdktn            the locally built cdktn patch image (EMULATOR_IMAGE_CDKTN), real-types.json plus
 *                                real-types-cdktn.json (types the patch makes real, each verified through its own API)
 * The overlay applies only when the image actually run is the cdktn one, so the stock pin keeps its strict list.
 */
const fs = require('fs');
const path = require('path');

const HERE = path.join(__dirname, '..');
const pin = k => (fs.readFileSync(path.join(HERE, 'emulator-image.env'), 'utf8').match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1];

function selected() {
  const flavour = process.env.T1_EMULATOR || 'stock';
  if (!['stock', 'cdktn'].includes(flavour)) throw new Error(`T1_EMULATOR must be stock or cdktn, got ${flavour}`);
  const image = flavour === 'cdktn' ? pin('EMULATOR_IMAGE_CDKTN') : pin('EMULATOR_IMAGE');
  if (process.env.EMULATOR_IMAGE && process.env.EMULATOR_IMAGE !== image) {
    throw new Error(`EMULATOR_IMAGE=${process.env.EMULATOR_IMAGE} disagrees with T1_EMULATOR=${flavour} (${image}); set T1_EMULATOR only`);
  }
  return { flavour, image, overlay: flavour === 'cdktn' ? path.join(HERE, 'real-types-cdktn.json') : null };
}

module.exports = { selected };
