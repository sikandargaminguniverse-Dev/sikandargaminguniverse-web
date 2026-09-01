#!/usr/bin/env node
/* Quick CLI:  node set-password.mjs squad newpassword
   Same thing the admin page does, for when you only have SSH. */
import { loadConfig, saveConfig, findRoom, hashPassword } from "./voice-server.mjs";

const [roomId, password] = process.argv.slice(2);
if (!roomId || !password) {
  console.log("Usage: node set-password.mjs <roomId> <newPassword>");
  console.log("       node set-password.mjs squad unlock   (removes the password)");
  process.exit(1);
}
const config = await loadConfig();
const room = findRoom(config, roomId);
if (!room) { console.error(`No room called "${roomId}".`); process.exit(1); }
if (password === "unlock") {
  room.locked = false; room.salt = ""; room.hash = "";
} else {
  const stored = hashPassword(password);
  room.locked = true; room.salt = stored.salt; room.hash = stored.hash;
}
config.updatedAt = new Date().toISOString();
await saveConfig(config);
console.log(room.locked ? `🔒 ${room.name} is now locked with the new password.` : `🔓 ${room.name} is open to everyone.`);
