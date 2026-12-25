import type { Config } from '../config.ts'
import { RUNTIME_DIR } from '../layout.ts'
import { HEADER } from './header.ts'

/** `package.blood`. Only the names depend on the configuration. */
export function emitBloodPackage({ service, prefix }: Config): string {
  const name = service.slice(0, service.indexOf('.'))
  return `${HEADER}Package {
    name: "${name}",
    entry: "${name}.main",
    deps: [Dep { name: "rn", source: .Path { path: "${RUNTIME_DIR}/rn" }, allow_ffi: true }],
    ffi: Ffi { symbols: ["${prefix}_*"] },
}
`
}

/** Blood 0.0.22 takes no path dependency outside the workspace, so `blood-rn sync` copies `rn` into it. */
export function emitBloodWorkspace(): string {
  return `${HEADER}// Git ignores ${RUNTIME_DIR}. After a fresh clone, \`blood-rn sync\` writes it.
Workspace { members: [".", "${RUNTIME_DIR}/rn"] }
`
}
