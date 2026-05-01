/**
 * No-sandbox provider — runs the agent directly on the host with no container isolation.
 *
 * Default form is `interactive()`-only:
 *   import { noSandbox } from "sandcastle/sandboxes/no-sandbox";
 *   await interactive({ agent: claudeCode("claude-opus-4-6"), sandbox: noSandbox() });
 *
 * With `allowAfk: true`, the provider satisfies `BindMountSandboxProvider` and is
 * accepted by `run()` / `createSandbox()`. The agent runs on the host with no
 * isolation — the worktree is the only boundary. Required for users running on
 * a Claude subscription (no `ANTHROPIC_API_KEY`) who can't use containers.
 */

import { copyFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { spawn, type StdioOptions } from "node:child_process";
import { createInterface } from "node:readline";
import type {
  NoSandboxProvider,
  NoSandboxHandle,
  BindMountSandboxProvider,
  BindMountSandboxHandle,
  ExecResult,
  InteractiveExecOptions,
} from "../SandboxProvider.js";

export interface NoSandboxOptions {
  /** Environment variables injected by this provider. Merged at launch time. */
  readonly env?: Record<string, string>;
  /**
   * Opt into AFK mode — return a `BindMountSandboxProvider` that `run()` and
   * `createSandbox()` will accept. The agent runs on the host; the worktree is
   * the only isolation. Use only when you've accepted that risk explicitly
   * (e.g. running on a Claude subscription with `merge-to-head` strategy).
   */
  readonly allowAfk?: boolean;
}

export interface NoSandboxAfkOptions extends NoSandboxOptions {
  readonly allowAfk: true;
}

const buildExec = (worktreePath: string, processEnv: NodeJS.ProcessEnv) => {
  return (
    command: string,
    opts?: {
      onLine?: (line: string) => void;
      cwd?: string;
      sudo?: boolean;
      stdin?: string;
    },
  ): Promise<ExecResult> => {
    const cwd = opts?.cwd ?? worktreePath;

    return new Promise((resolve, reject) => {
      const proc = spawn("sh", ["-c", command], {
        cwd,
        env: processEnv,
        stdio: [opts?.stdin !== undefined ? "pipe" : "ignore", "pipe", "pipe"],
      });

      if (opts?.stdin !== undefined) {
        proc.stdin!.write(opts.stdin);
        proc.stdin!.end();
      }

      const stdoutChunks: string[] = [];
      const stderrChunks: string[] = [];

      if (opts?.onLine) {
        const rl = createInterface({ input: proc.stdout! });
        rl.on("line", (line) => {
          stdoutChunks.push(line);
          opts.onLine!(line);
        });
      } else {
        proc.stdout!.on("data", (chunk: Buffer) => {
          stdoutChunks.push(chunk.toString());
        });
      }

      proc.stderr!.on("data", (chunk: Buffer) => {
        stderrChunks.push(chunk.toString());
      });

      proc.on("error", (error) => {
        reject(new Error(`exec failed: ${error.message}`));
      });

      proc.on("close", (code) => {
        resolve({
          stdout: stdoutChunks.join(opts?.onLine ? "\n" : ""),
          stderr: stderrChunks.join(""),
          exitCode: code ?? 0,
        });
      });
    });
  };
};

const buildInteractiveExec = (
  worktreePath: string,
  processEnv: NodeJS.ProcessEnv,
) => {
  return (
    args: string[],
    opts: InteractiveExecOptions,
  ): Promise<{ exitCode: number }> => {
    return new Promise((resolve, reject) => {
      const [cmd, ...rest] = args;
      const proc = spawn(cmd!, rest, {
        cwd: opts.cwd ?? worktreePath,
        env: processEnv,
        stdio: [opts.stdin, opts.stdout, opts.stderr] as StdioOptions,
      });

      proc.on("error", (error: Error) => {
        reject(new Error(`exec failed: ${error.message}`));
      });

      proc.on("close", (code: number | null) => {
        resolve({ exitCode: code ?? 0 });
      });
    });
  };
};

const copyFileEnsuringDir = async (
  src: string,
  dest: string,
): Promise<void> => {
  await mkdir(dirname(dest), { recursive: true });
  await copyFile(src, dest);
};

export function noSandbox(
  options: NoSandboxAfkOptions,
): BindMountSandboxProvider;
export function noSandbox(options?: NoSandboxOptions): NoSandboxProvider;
export function noSandbox(
  options?: NoSandboxOptions,
): NoSandboxProvider | BindMountSandboxProvider {
  const env = options?.env ?? {};

  if (options?.allowAfk) {
    return {
      tag: "bind-mount",
      name: "no-sandbox",
      env,
      sandboxHomedir: undefined,
      create: async (createOptions): Promise<BindMountSandboxHandle> => {
        const worktreePath = createOptions.worktreePath;
        const processEnv = { ...process.env, ...createOptions.env };

        return {
          worktreePath,
          exec: buildExec(worktreePath, processEnv),
          interactiveExec: buildInteractiveExec(worktreePath, processEnv),
          copyFileIn: copyFileEnsuringDir,
          copyFileOut: copyFileEnsuringDir,
          close: async () => {},
        };
      },
    };
  }

  return {
    tag: "none",
    name: "no-sandbox",
    env,
    create: async (createOptions): Promise<NoSandboxHandle> => {
      const worktreePath = createOptions.worktreePath;
      const processEnv = { ...process.env, ...createOptions.env };

      return {
        worktreePath,
        exec: buildExec(worktreePath, processEnv),
        interactiveExec: buildInteractiveExec(worktreePath, processEnv),
        close: async () => {},
      };
    },
  };
}
