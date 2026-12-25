import type { Config } from '../config.ts'
import { builtFiles, NITROGEN_DIR, packagingFiles } from '../layout.ts'
import { cppFiles, rebuildHint } from './npm.ts'
import { HASH_HEADER, HEADER } from './header.ts'

/** The pod. React Native's autolinking finds it in the package directory. */
export function emitPodspec(config: Config): string {
  const { iosModuleName, iosDeploymentTarget } = config
  const { xcframework } = builtFiles(config)
  const hint = rebuildHint('ios', config)
  return `${HASH_HEADER}require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))
homepage = package["homepage"] || "https://www.npmjs.com/package/#{package["name"]}"

unless File.directory?(File.join(__dir__, "${xcframework}"))
  raise "${xcframework} is missing in #{__dir__}. " \\
    "${hint}"
end

Pod::Spec.new do |s|
  s.name         = "${iosModuleName}"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = homepage
  s.license      = package["license"]
  s.authors      = package["author"] || package["name"]

  s.platforms    = { :ios => "${iosDeploymentTarget}" }
  s.source       = { :git => "#{homepage}.git", :tag => "#{s.version}" }

  s.source_files = [
${[packagingFiles(config).iosBridge, ...cppFiles(config)].map((file) => `    "${file}",\n`).join('')}  ]

  # Blood has no x86_64 simulator target. Set this before add_nitrogen_files and
  # install_modules_dependencies: both add to it, and a later assignment would drop their settings.
  s.pod_target_xcconfig = { "EXCLUDED_ARCHS[sdk=iphonesimulator*]" => "x86_64" }
  s.user_target_xcconfig = { "EXCLUDED_ARCHS[sdk=iphonesimulator*]" => "x86_64" }

  load "${NITROGEN_DIR}/generated/ios/${iosModuleName}+autolinking.rb"
  add_nitrogen_files(s)

  s.vendored_frameworks = "${xcframework}"
  s.dependency "React-jsi"
  s.dependency "React-callinvoker"
  install_modules_dependencies(s)
end
`
}

/** The bridging header of Nitro's module template: for what Swift code would need. This pod has none. */
export function emitIosBridge(): string {
  return `${HEADER}#pragma once\n`
}
