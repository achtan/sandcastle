import { describe, expect, it } from "vitest";
import { noSandbox } from "./no-sandbox.js";

describe("noSandbox", () => {
  it("returns a provider with tag 'none'", () => {
    const provider = noSandbox();
    expect(provider.tag).toBe("none");
    expect(provider.name).toBe("no-sandbox");
    expect(provider.env).toEqual({});
  });

  it("merges env from options", () => {
    const provider = noSandbox({ env: { FOO: "bar" } });
    expect(provider.env).toEqual({ FOO: "bar" });
  });

  describe("handle", () => {
    it("exec runs a command on the host and returns output", async () => {
      const provider = noSandbox();
      const handle = await provider.create({
        worktreePath: process.cwd(),
        env: {},
      });

      const result = await handle.exec('echo "hello world"');
      expect(result.stdout).toContain("hello world");
      expect(result.exitCode).toBe(0);
    });

    it("exec returns non-zero exit code on failure", async () => {
      const provider = noSandbox();
      const handle = await provider.create({
        worktreePath: process.cwd(),
        env: {},
      });

      const result = await handle.exec("exit 42");
      expect(result.exitCode).toBe(42);
    });

    it("exec supports onLine streaming callback", async () => {
      const provider = noSandbox();
      const handle = await provider.create({
        worktreePath: process.cwd(),
        env: {},
      });

      const lines: string[] = [];
      const result = await handle.exec('echo "line1"; echo "line2"', {
        onLine: (line) => lines.push(line),
      });

      expect(lines).toEqual(["line1", "line2"]);
      expect(result.stdout).toContain("line1");
      expect(result.exitCode).toBe(0);
    });

    it("exec respects cwd option", async () => {
      const provider = noSandbox();
      const handle = await provider.create({
        worktreePath: "/tmp",
        env: {},
      });

      const result = await handle.exec("pwd", { cwd: "/tmp" });
      expect(result.stdout.trim()).toBe("/tmp");
    });

    it("exec ignores sudo option (no-op)", async () => {
      const provider = noSandbox();
      const handle = await provider.create({
        worktreePath: process.cwd(),
        env: {},
      });

      // sudo is a no-op — the command should still run successfully
      const result = await handle.exec('echo "test"', { sudo: true });
      expect(result.stdout).toContain("test");
      expect(result.exitCode).toBe(0);
    });

    it("exec passes env vars to spawned processes", async () => {
      const provider = noSandbox();
      const handle = await provider.create({
        worktreePath: process.cwd(),
        env: { MY_TEST_VAR: "sandcastle_test_value" },
      });

      const result = await handle.exec("echo $MY_TEST_VAR");
      expect(result.stdout.trim()).toBe("sandcastle_test_value");
    });

    it("interactiveExec spawns process and returns exit code", async () => {
      const provider = noSandbox();
      const handle = await provider.create({
        worktreePath: process.cwd(),
        env: {},
      });

      const result = await handle.interactiveExec(["sh", "-c", "exit 0"], {
        stdin: process.stdin,
        stdout: process.stdout,
        stderr: process.stderr,
      });

      expect(result.exitCode).toBe(0);
    });

    it("close is a no-op and does not throw", async () => {
      const provider = noSandbox();
      const handle = await provider.create({
        worktreePath: process.cwd(),
        env: {},
      });

      await expect(handle.close()).resolves.toBeUndefined();
    });
  });

  describe("allowAfk", () => {
    it("returns a bind-mount provider so run()/createSandbox() accept it", () => {
      const provider = noSandbox({ allowAfk: true });
      expect(provider.tag).toBe("bind-mount");
      expect(provider.name).toBe("no-sandbox");
      expect(provider.sandboxHomedir).toBeUndefined();
    });

    it("merges env from options in AFK mode", () => {
      const provider = noSandbox({ allowAfk: true, env: { FOO: "bar" } });
      expect(provider.env).toEqual({ FOO: "bar" });
    });

    it("AFK handle exposes copyFileIn and copyFileOut", async () => {
      const { mkdtemp, writeFile, readFile, rm } =
        await import("node:fs/promises");
      const { tmpdir } = await import("node:os");
      const { join } = await import("node:path");

      const dir = await mkdtemp(join(tmpdir(), "no-sandbox-afk-"));
      try {
        const src = join(dir, "src.txt");
        const dest = join(dir, "nested", "dest.txt");
        await writeFile(src, "hello afk");

        const provider = noSandbox({ allowAfk: true });
        const handle = await provider.create({
          worktreePath: dir,
          hostRepoPath: dir,
          mounts: [],
          env: {},
        });

        await handle.copyFileIn(src, dest);
        expect(await readFile(dest, "utf8")).toBe("hello afk");

        const out = join(dir, "out", "out.txt");
        await handle.copyFileOut(src, out);
        expect(await readFile(out, "utf8")).toBe("hello afk");
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });

    it("AFK handle exec runs commands on the host", async () => {
      const provider = noSandbox({ allowAfk: true });
      const handle = await provider.create({
        worktreePath: process.cwd(),
        hostRepoPath: process.cwd(),
        mounts: [],
        env: {},
      });

      const result = await handle.exec('echo "afk hello"');
      expect(result.stdout).toContain("afk hello");
      expect(result.exitCode).toBe(0);
    });
  });
});
