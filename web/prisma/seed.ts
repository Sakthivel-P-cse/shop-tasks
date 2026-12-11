import "dotenv/config";
import { normalizePhone, passwordSchema } from "@shop/shared";
import { db } from "@/lib/db";
import { hashPassword } from "@/server/auth/password";

async function main() {
  await db.taskType.createMany({
    data: [
      { name: "Open shop", steps: [{ name: "Open shop", proofs: ["LOCATION", "QR"] }] },
      { name: "Cleaning", steps: [{ name: "Clean the shop", proofs: ["PHOTO"] }] },
      { name: "Print labels", steps: [{ name: "Print labels", proofs: ["CHECK"] }] },
      { name: "Fire extinguisher", steps: [{ name: "Check the gauge and date", proofs: ["PHOTO"] }] },
      { name: "Freezer", steps: [{ name: "Read the temperature", proofs: ["NUMBER"] }] },
      { name: "Vehicle", steps: [{ name: "Check tyres, lights and fluids", proofs: ["CHECK"] }] },
    ],
    skipDuplicates: true,
  });
  if (await db.user.findFirst({ where: { role: "ADMIN", active: true } })) {
    process.stdout.write("An admin already exists.\n");
    return;
  }
  const name = process.env.SEED_ADMIN_NAME;
  const phone = normalizePhone(process.env.SEED_ADMIN_PHONE ?? "");
  const password = passwordSchema.parse(process.env.SEED_ADMIN_PASSWORD);
  if (!name || !phone) throw new Error("Set SEED_ADMIN_NAME and a valid SEED_ADMIN_PHONE");
  await db.user.create({ data: { name, phone, role: "ADMIN", passwordHash: await hashPassword(password) } });
  process.stdout.write(`Admin created for ${phone}. They must change the password at first login.\n`);
}

main()
  .catch((e: unknown) => {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
