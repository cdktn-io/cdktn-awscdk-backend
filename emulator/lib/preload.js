/**
 * For the tier's own apps (emulator/apps/*.ts): resolve aws-cdk-lib, constructs, cdktn and the backend itself
 * (`@cdktn/awscdk-backend`, the built bridge/lib) from bridge/, which emulator/ has no node_modules for; the app and
 * the bridge share one module instance (as coverage/shim/preload.ts does).
 */
const Module = require('module');
const path = require('path');
const BRIDGE = path.resolve(__dirname, '..', '..', 'bridge');
const parent = { id: 't1', filename: path.join(BRIDGE, 'x.js'), paths: Module._nodeModulePaths(BRIDGE) };
const orig = Module._resolveFilename;
Module._resolveFilename = function (request, p, isMain, opts) {
  if (/^(aws-cdk-lib|constructs|cdktn|@cdktn\/awscdk-backend)(\/|$)/.test(request)) return orig.call(this, request, parent, isMain, opts);
  return orig.call(this, request, p, isMain, opts);
};
