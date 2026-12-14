// Starts the bundled language server and waits for its answer to `initialize`.
// Unit tests run the sources; this catches bundling problems.
import { spawn } from "node:child_process";

const server = spawn(process.execPath, ["packages/server/dist/server.cjs", "--stdio"], {
  stdio: ["pipe", "pipe", "inherit"],
});
const body = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { processId: null, rootUri: null, capabilities: {} },
});
const timer = setTimeout(() => finish(1, "no answer within 20 seconds"), 20000);
let received = "";

function finish(code, message) {
  clearTimeout(timer);
  server.kill();
  console.log(`server bundle: ${message}`);
  process.exitCode = code;
}

server.on("exit", (code) => code !== null && code !== 0 && finish(1, `exited with code ${code}`));
server.stdout.on("data", (chunk) => {
  received += chunk;
  if (received.includes('"serverInfo"')) {
    finish(0, "ok");
  }
});
server.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
