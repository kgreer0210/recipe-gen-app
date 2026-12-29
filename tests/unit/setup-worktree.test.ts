import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT_PATH = path.resolve(__dirname, "../../scripts/setup-worktree.mjs");
const DUMMY_SECRET = "dummy-worktree-secret-do-not-log";
const EXISTING_WORKTREE_VALUE = "already-present-worktree-env";

type Fixture = {
  root: string;
  projectRoot: string;
  worktree: string;
  binDir: string;
};

const fixtures: Fixture[] = [];

function runGit(cwd: string, args: string[]) {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Worktree Test",
      GIT_AUTHOR_EMAIL: "worktree-test@example.com",
      GIT_COMMITTER_NAME: "Worktree Test",
      GIT_COMMITTER_EMAIL: "worktree-test@example.com",
    },
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr || result.stdout}`);
  }
  return result;
}

function writeStub(binDir: string, name: string) {
  const stubPath = path.join(binDir, name);
  fs.writeFileSync(stubPath, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
}

function createFixture(): Fixture {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "setup-worktree-"));
  const projectRoot = path.join(root, "project");
  const worktree = path.join(root, "worktree");
  const binDir = path.join(root, "bin");

  fs.mkdirSync(projectRoot);
  fs.mkdirSync(binDir);
  writeStub(binDir, "npm");
  writeStub(binDir, "npx");

  runGit(projectRoot, ["init", "-b", "main"]);
  fs.writeFileSync(
    path.join(projectRoot, ".gitignore"),
    ".env*\n!.env.example\n!.env.public\n",
  );
  fs.writeFileSync(path.join(projectRoot, "README.md"), "fixture\n");
  fs.writeFileSync(path.join(projectRoot, ".env.example"), "SECRET=\n");
  runGit(projectRoot, ["add", ".gitignore", "README.md", ".env.example"]);
  runGit(projectRoot, ["commit", "-m", "init"]);

  fs.writeFileSync(path.join(projectRoot, ".env.local"), `SECRET=${DUMMY_SECRET}\n`);
  fs.writeFileSync(path.join(projectRoot, ".env.tracked"), `TRACKED=${DUMMY_SECRET}\n`);
  runGit(projectRoot, ["add", "-f", ".env.tracked"]);
  runGit(projectRoot, ["commit", "-m", "track env"]);
  fs.mkdirSync(path.join(projectRoot, ".env.folder"));
  fs.writeFileSync(path.join(projectRoot, ".env.folder", "nested"), `NESTED=${DUMMY_SECRET}\n`);
  fs.writeFileSync(path.join(projectRoot, ".env.production.example"), `EXAMPLE=${DUMMY_SECRET}\n`);
  fs.writeFileSync(path.join(projectRoot, ".env.public"), `PUBLIC=${DUMMY_SECRET}\n`);

  runGit(projectRoot, ["worktree", "add", worktree, "-b", "thread"]);

  const fixture = { root, projectRoot, worktree, binDir };
  fixtures.push(fixture);
  return fixture;
}

function runSetup(
  cwd: string,
  fixture: Fixture,
  extraEnv: Record<string, string | undefined> = {},
) {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${fixture.binDir}${path.delimiter}${process.env.PATH ?? ""}`,
  };
  delete env.T3CODE_PROJECT_ROOT;
  for (const [key, value] of Object.entries(extraEnv)) {
    if (value === undefined) {
      delete env[key];
    } else {
      env[key] = value;
    }
  }

  return spawnSync(process.execPath, [SCRIPT_PATH], {
    cwd,
    encoding: "utf8",
    env,
  });
}

function combinedOutput(result: ReturnType<typeof runSetup>) {
  return `${result.stdout ?? ""}${result.stderr ?? ""}`;
}

afterEach(() => {
  while (fixtures.length > 0) {
    const fixture = fixtures.pop();
    if (fixture) {
      fs.rmSync(fixture.root, { recursive: true, force: true });
    }
  }
});

describe("setup-worktree env linking", { timeout: 20_000 }, () => {
  it("links gitignored .env files from the project root into a worktree", () => {
    const fixture = createFixture();
    const result = runSetup(fixture.worktree, fixture, {
      T3CODE_PROJECT_ROOT: fixture.projectRoot,
    });

    expect(result.status).toBe(0);
    const dest = path.join(fixture.worktree, ".env.local");
    expect(fs.lstatSync(dest).isSymbolicLink() || fs.lstatSync(dest).isFile()).toBe(true);
    expect(fs.readFileSync(dest, "utf8")).toContain(DUMMY_SECRET);
    expect(combinedOutput(result)).toContain("[setup-worktree]");
    expect(combinedOutput(result)).toContain(".env.local");
    expect(combinedOutput(result)).not.toContain(DUMMY_SECRET);
  });

  it("skips example files, tracked env files, directories, and non-gitignored files", () => {
    const fixture = createFixture();
    const result = runSetup(fixture.worktree, fixture, {
      T3CODE_PROJECT_ROOT: fixture.projectRoot,
    });

    expect(result.status).toBe(0);
    const exampleDest = path.join(fixture.worktree, ".env.example");
    expect(fs.existsSync(exampleDest)).toBe(true);
    expect(fs.lstatSync(exampleDest).isSymbolicLink()).toBe(false);
    expect(fs.readFileSync(exampleDest, "utf8")).toBe("SECRET=\n");
    expect(fs.existsSync(path.join(fixture.worktree, ".env.production.example"))).toBe(false);
    expect(fs.existsSync(path.join(fixture.worktree, ".env.tracked"))).toBe(true);
    expect(fs.lstatSync(path.join(fixture.worktree, ".env.tracked")).isSymbolicLink()).toBe(false);
    expect(fs.existsSync(path.join(fixture.worktree, ".env.folder"))).toBe(false);
    expect(fs.existsSync(path.join(fixture.worktree, ".env.public"))).toBe(false);
    expect(combinedOutput(result)).not.toContain(DUMMY_SECRET);
  });

  it("leaves an env file that already exists in the worktree untouched", () => {
    const fixture = createFixture();
    const dest = path.join(fixture.worktree, ".env.local");
    fs.writeFileSync(dest, `${EXISTING_WORKTREE_VALUE}\n`);

    const result = runSetup(fixture.worktree, fixture, {
      T3CODE_PROJECT_ROOT: fixture.projectRoot,
    });

    expect(result.status).toBe(0);
    expect(fs.lstatSync(dest).isSymbolicLink()).toBe(false);
    expect(fs.readFileSync(dest, "utf8")).toBe(`${EXISTING_WORKTREE_VALUE}\n`);
    expect(combinedOutput(result)).not.toContain(DUMMY_SECRET);
    expect(combinedOutput(result)).not.toContain(EXISTING_WORKTREE_VALUE);
  });

  it("skips env linking when T3CODE_PROJECT_ROOT is unset", () => {
    const fixture = createFixture();
    const result = runSetup(fixture.worktree, fixture);

    expect(result.status).toBe(0);
    expect(fs.existsSync(path.join(fixture.worktree, ".env.local"))).toBe(false);
    expect(combinedOutput(result)).toContain("[setup-worktree]");
    expect(combinedOutput(result)).not.toContain(DUMMY_SECRET);
  });

  it("skips env linking when T3CODE_PROJECT_ROOT resolves to the current directory", () => {
    const fixture = createFixture();
    const result = runSetup(fixture.projectRoot, fixture, {
      T3CODE_PROJECT_ROOT: fixture.projectRoot,
    });

    expect(result.status).toBe(0);
    expect(fs.lstatSync(path.join(fixture.projectRoot, ".env.local")).isSymbolicLink()).toBe(false);
    expect(fs.readFileSync(path.join(fixture.projectRoot, ".env.local"), "utf8")).toContain(
      DUMMY_SECRET,
    );
    expect(combinedOutput(result)).not.toContain(DUMMY_SECRET);
  });

  it("skips env linking when T3CODE_PROJECT_ROOT is not an existing directory", () => {
    const fixture = createFixture();
    const result = runSetup(fixture.worktree, fixture, {
      T3CODE_PROJECT_ROOT: path.join(fixture.root, "missing-root"),
    });

    expect(result.status).toBe(0);
    expect(fs.existsSync(path.join(fixture.worktree, ".env.local"))).toBe(false);
    expect(combinedOutput(result)).not.toContain(DUMMY_SECRET);
  });
});
