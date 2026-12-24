const { getDefaultConfig } = require('expo/metro-config')
const path = require('path')

const config = getDefaultConfig(__dirname)
const moduleDir = path.resolve(__dirname, '../hello-module')
config.watchFolders = [moduleDir]
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')]
config.resolver.blockList = [...[config.resolver.blockList].flat().filter(Boolean), new RegExp(moduleDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/node_modules/.*')]
module.exports = config
