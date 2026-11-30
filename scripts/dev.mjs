import { spawn } from "node:child_process";
import net from "node:net";
import process from "node:process";

const port = Number(process.env.POSTGRES_PORT ?? 5432);
const host = process.env.POSTGRES_HOST ?? "127.0.0.1";

if (!(await canConnect(host, port))) {
  console.log("Starting Postgres…");
  const code = await run("docker", ["compose", "up", "-d", "--wait", "postgres"]);
  if (code !== 0) {
    console.error("Postgres did not start. Install Docker and run this from the repository root.");
    process.exit(code || 1);
  }
}

const child = spawn("npm", ["run", "dev:services"], { stdio: "inherit" });
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 0);
});

function canConnect(hostname, targetPort) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: hostname, port: targetPort });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(800);
    socket.on("connect", () => done(true));
    socket.on("timeout", () => done(false));
    socket.on("error", () => done(false));
  });
}

function run(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.on("exit", (code) => resolve(code ?? 1));
    child.on("error", () => resolve(1));
  });
}
