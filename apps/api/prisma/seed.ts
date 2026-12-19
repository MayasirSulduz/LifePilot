import 'dotenv/config';
import { prisma } from '../src/lib/prisma';
import { ensureStaticContent } from '../src/services/staticContent';

async function main() {
  await ensureStaticContent();
  const [legal, help, badges] = await Promise.all([
    prisma.legalDocument.count(),
    prisma.helpArticle.count(),
    prisma.badge.count(),
  ]);
  console.log(`Seed complete: ${legal} legal documents, ${help} help articles, ${badges} badges.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());
