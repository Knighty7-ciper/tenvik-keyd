import assert from "node:assert/strict";
import test from "node:test";
import { pendingInvitations } from "./invitations";

test("pending invitations asks only for pending links in the tenant", async () => {
  let findManyArgs: unknown;
  const globalForPrisma = globalThis as { prisma?: unknown };
  const previous = globalForPrisma.prisma;

  globalForPrisma.prisma = {
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        $executeRaw: async () => 0,
        $queryRaw: async () => [],
        invitation: {
          findMany: async (args: unknown) => {
            findManyArgs = args;
            return [];
          },
        },
      };
      return fn(tx);
    },
  };

  try {
    const result = await pendingInvitations("tenant-1");
    assert.deepEqual(result, []);
    const args = findManyArgs as {
      where?: { tenantId?: string; status?: string };
    };
    assert.deepEqual(args.where, { tenantId: "tenant-1", status: "pending" });
  } finally {
    if (previous === undefined) {
      delete globalForPrisma.prisma;
    } else {
      globalForPrisma.prisma = previous;
    }
  }
});
