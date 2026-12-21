import { PrismaClient } from '../../generated/prisma';
import { dbLog } from './loggerConfig';

const prisma = new PrismaClient({
  log: ['query', 'info', 'warn', 'error'],
});

export const connectDatabase = async (): Promise<void> => {
  const maxRetries = 5;
  const retryDelay = 2000;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    dbLog.warn(
      `Attempting to connect to the database (Attempt ${attempt}/${maxRetries})...`,
    );
    try {
      await prisma.$connect();
      dbLog.info('Database connected successfully');
      return;
    } catch (error) {
      dbLog.error(
        `Database connection attempt ${attempt}/${maxRetries} failed: ${error}`,
      );

      if (attempt === maxRetries) {
        dbLog.error('All database connection attempts failed. Exiting...');
        process.exit(1);
      }

      dbLog.info(
        `Retrying database connection in ${retryDelay / 1000} seconds...`,
      );
      await new Promise((resolve) => setTimeout(resolve, retryDelay));
    }
  }
};

export const disconnectDatabase = async (): Promise<void> => {
  try {
    await prisma.$disconnect();
    dbLog.info('Database disconnected successfully');
  } catch (error) {
    dbLog.error(`Error disconnecting from database: ${error}`);
  }
};

export default prisma;
