const { getDefaultConfig } = require('expo/metro-config')
const path = require('path')

const config = getDefaultConfig(__dirname)
const linked = [path.resolve(__dirname, '../hello-module'), path.resolve(__dirname, '../../bench/cpp-nitro')]
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

config.watchFolders = linked
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')]
// the linked packages have their own node_modules (for nitrogen/tsc): never bundle those copies
config.resolver.blockList = [
  ...[config.resolver.blockList].flat().filter(Boolean),
  ...linked.map((dir) => new RegExp(escape(dir) + '/node_modules/.*')),
]
module.exports = config
