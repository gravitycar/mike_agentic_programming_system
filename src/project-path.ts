import { resolve } from 'path';

/** The project whose .maps/ the server uses: the explicit argument, else the Claude session's folder. */
export function resolveProjectPath(
  arg: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd()
): string {
  return resolve(arg || env.CLAUDE_PROJECT_DIR || cwd);
}
