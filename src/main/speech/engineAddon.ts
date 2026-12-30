/** Stands in for sherpa-onnx-node/addon.js (see build-electron.mjs): loads the engine Nebulore ships. */
import path from 'node:path';

const dir = process.env.OSMIUM_SPEECH_ENGINE;
if (!dir) throw new Error('OSMIUM_SPEECH_ENGINE is not set');
// eslint-disable-next-line @typescript-eslint/no-require-imports
module.exports = require(path.join(dir, 'sherpa-onnx.node'));
