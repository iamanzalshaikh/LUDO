// Creates a super admin, or resets the password of an existing one.
// Usage: npm run admin:create -- <email> <password>
import { readFileSync, existsSync } from "fs";
import { PrismaClient } from "@prisma/client";
import { hashPassword, uuidv7, verifyPassword } from "../src/api/core";

if (existsSync(".env.local")) {
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^"(.*)"$/, "$1");
  }
}

const [rawEmail, password] = process.argv.slice(2);
if (!rawEmail || !password) {
  console.error("Usage: npm run admin:create -- <email> <password>");
  process.exit(1);
}
const email = rawEmail.trim().toLowerCase();
const prisma = new PrismaClient();

async function main() {
  const passwordHash = await hashPassword(password);
  const admin = await prisma.adminUser.upsert({
    where: { email },
    create: { id: uuidv7(), email, role: "super_admin", passwordHash },
    update: { role: "super_admin", status: "active", passwordHash },
  });
  if (!verifyPassword(password, admin.passwordHash)) throw new Error("Stored password does not verify");
  console.log(`Admin ready: ${admin.email} (${admin.role}, ${admin.status})`);
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
