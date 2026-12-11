import "dotenv/config";
import { db } from "@/lib/db";
import { tick } from "@/server/jobs/tick";

try {
  const result = await tick(new Date());
  console.log(JSON.stringify(result));
  if (result.failed.length) process.exitCode = 1;
} finally {
  await db.$disconnect();
}
