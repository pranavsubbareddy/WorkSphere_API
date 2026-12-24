/**
 * Seed script: creates default roles/permissions and the super admin account
 * configured through SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD in .env.
 *
 * Usage: npm run seed
 */
const { config } = require('../src/config/environment');
const logger = require('../src/config/logger');
const { connectDB, disconnectDB } = require('../src/config/database');
const { seedDatabase } = require('../src/config/seed');

async function main() {
  if (!config.mongoUri) {
    throw new Error('MONGODB_URI is not configured');
  }
  await connectDB();
  logger.info('Running database seed', { environment: config.env });
  await seedDatabase();
  await disconnectDB();
  logger.info('Database seed finished');
  console.log('Seed finished successfully.');
}

main().catch(async (error) => {
  console.error('Seed failed:', error.message);
  await disconnectDB().catch(() => {});
  process.exit(1);
});
