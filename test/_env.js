// Imported first by every test file: ESM runs imports before the test file's own code,
// so the environment must be set in a module of its own.
process.env.KAIZEN_DB = ":memory:";
process.env.KAIZEN_QUIET = "1";
process.env.KAIZEN_HOME = (await import("node:fs")).mkdtempSync((await import("node:path")).join((await import("node:os")).tmpdir(), "kaizen-test-"));
