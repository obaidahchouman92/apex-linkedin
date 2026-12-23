// Starts the local backend and the web app together, on Windows and Linux.
import { spawn } from "node:child_process";

const env = { ...process.env, API_INTERNAL_URL: "http://127.0.0.1:4000", NEXT_TELEMETRY_DISABLED: "1" };
const node = process.execPath;
const children = [
  spawn(node, ["--import", "tsx", "scripts/dev-backend.ts", ...process.argv.slice(2)], { stdio: "inherit", env }),
  spawn(node, ["../../node_modules/next/dist/bin/next", "dev", "--hostname", "127.0.0.1"], {
    stdio: "inherit",
    env,
    cwd: "apps/web",
  }),
];

const stop = () => children.forEach((child) => child.kill());
children.forEach((child) => child.on("exit", stop));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
