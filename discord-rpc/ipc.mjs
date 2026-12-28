import { randomUUID } from "node:crypto";
import { createConnection } from "node:net";

const frameLimit = 1024 * 1024;
const timeoutMs = 2500;

export function encode(opcode, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  const header = Buffer.alloc(8);
  header.writeUInt32LE(opcode);
  header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}

export function openIpc(path, appId) {
  return new Promise((resolve, reject) => {
    const socket = createConnection(path);
    let handshakeComplete = false;
    let buffer = Buffer.alloc(0);
    let pending;
    const handshakeTimer = setTimeout(() => socket.destroy(new Error("Discord IPC timeout")), timeoutMs);

    socket.on("error", (error) => {
      if (!handshakeComplete) reject(error);
      pending?.reject(error);
    });
    socket.on("close", () => {
      clearTimeout(handshakeTimer);
      const error = new Error("Discord IPC closed");
      if (!handshakeComplete) reject(error);
      pending?.reject(error);
    });
    socket.once("connect", () => socket.write(encode(0, { v: 1, client_id: appId })));

    const client = {
      get closed() { return socket.destroyed; },
      close() { socket.end(); socket.destroy(); },
      async setActivity(activity) {
        if (socket.destroyed || pending) throw new Error("Discord IPC unavailable");
        const nonce = randomUUID();
        let timer;
        try {
          await new Promise((resolveRequest, rejectRequest) => {
            pending = { nonce, resolve: resolveRequest, reject: rejectRequest };
            timer = setTimeout(() => socket.destroy(new Error("Discord activity timeout")), timeoutMs);
            socket.write(encode(1, { cmd: "SET_ACTIVITY", args: { pid: process.pid, activity }, nonce }));
          });
        } finally {
          clearTimeout(timer);
          pending = undefined;
        }
      }
    };

    const receive = (opcode, payload) => {
      if (opcode === 2) {
        socket.destroy(new Error("Discord rejected or closed the RPC session"));
      } else if (opcode === 3) {
        socket.write(encode(4, payload));
      } else if (opcode === 1 && payload.evt === "READY" && !handshakeComplete) {
        handshakeComplete = true;
        clearTimeout(handshakeTimer);
        resolve(client);
      } else if (opcode === 1 && pending && payload.nonce === pending.nonce) {
        if (payload.evt === "ERROR") {
          const reason = payload.data?.message ? `: ${payload.data.message}` : "";
          pending.reject(new Error(`Discord rejected SET_ACTIVITY${reason}`));
        } else {
          pending.resolve();
        }
      }
    };

    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      try {
        while (buffer.length >= 8) {
          const length = buffer.readUInt32LE(4);
          if (length > frameLimit) throw new Error("Oversized Discord IPC frame");
          if (buffer.length < length + 8) break;
          const opcode = buffer.readUInt32LE();
          const payload = JSON.parse(buffer.toString("utf8", 8, 8 + length));
          buffer = buffer.subarray(8 + length);
          receive(opcode, payload);
        }
      } catch {
        socket.destroy(new Error("Invalid Discord IPC frame"));
      }
    });
  });
}

export async function connectDiscord(appId) {
  for (let index = 0; index < 10; index++) {
    try {
      return await openIpc(`\\\\.\\pipe\\discord-ipc-${index}`, appId);
    } catch (error) {
      if (!["ENOENT", "ECONNREFUSED", "EBUSY"].includes(error.code)) throw error;
    }
  }
  throw new Error("Discord desktop IPC is not available");
}
