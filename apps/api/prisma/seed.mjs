import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is required to seed the demo match");
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

const matchId = "00000000-0000-4000-8000-000000000001";

try {
  const match = await prisma.match.upsert({
    where: { id: matchId },
    update: {
      name: "Krikbuzz Showcase",
      teamA: "India",
      teamB: "Australia",
      status: "LIVE",
      currentInnings: 1,
      currentOver: 0,
      legalBalls: 3,
      totalRuns: 9,
      totalWickets: 0,
    },
    create: {
      id: matchId,
      name: "Krikbuzz Showcase",
      teamA: "India",
      teamB: "Australia",
      status: "LIVE",
      currentInnings: 1,
      currentOver: 0,
      legalBalls: 3,
      totalRuns: 9,
      totalWickets: 0,
    },
  });

  await prisma.ball.deleteMany({ where: { matchId } });
  await prisma.ball.createMany({
    data: [
      {
        matchId,
        seq: 1,
        innings: 1,
        overNumber: 1,
        deliveryNumber: 1,
        batter: "Rohit Sharma",
        bowler: "Mitchell Starc",
        batterRuns: 4,
        extras: 0,
        totalRuns: 4,
        isLegal: true,
        commentary: "Rohit Sharma scores 4 runs from Mitchell Starc.",
      },
      {
        matchId,
        seq: 2,
        innings: 1,
        overNumber: 1,
        deliveryNumber: 2,
        batter: "Rohit Sharma",
        bowler: "Mitchell Starc",
        batterRuns: 0,
        extras: 1,
        totalRuns: 1,
        extraType: "WIDE",
        isLegal: false,
        commentary: "Mitchell Starc concedes 1 extra run.",
      },
      {
        matchId,
        seq: 3,
        innings: 1,
        overNumber: 1,
        deliveryNumber: 3,
        batter: "Rohit Sharma",
        bowler: "Mitchell Starc",
        batterRuns: 4,
        extras: 0,
        totalRuns: 4,
        isLegal: true,
        commentary: "Rohit Sharma scores 4 runs from Mitchell Starc.",
      },
    ],
  });

  console.log(`Seeded ${match.name} (${match.id})`);
} finally {
  await prisma.$disconnect();
}
