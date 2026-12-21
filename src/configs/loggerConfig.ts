import { createLogger, format, level, transports } from 'winston';
import path from 'path';
import fs from 'fs';
import 'winston-daily-rotate-file';
import { NODE_ENV } from './envConfig';

const logDir = path.join(__dirname, '../../', 'logs');
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

const { combine, timestamp, label, printf, colorize } = format;

const logLevels = {
  levels: {
    error: 0,
    warn: 1,
    info: 2,
  },
  colors: {
    error: 'red',
    warn: 'yellow',
    info: 'green',
  },
};

function logger(labelName: string) {
  return createLogger({
    levels: logLevels.levels,
    format: combine(
      label({ label: labelName }),
      timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
      printf(({ timestamp, level, message, label }) => {
        return `[${level}] : ${timestamp} [${label}] : ${message}`;
      }),
    ),
    transports: [
      new transports.Console({
        level: 'info',
        format: format.combine(colorize({ all: true }), format.simple()),
      }),

      new transports.DailyRotateFile({
        level: 'error',
        filename: 'logs/error-%DATE%.log',
        datePattern: 'YYYY-MM-DD-HH',
        zippedArchive: true,
        maxSize: '20m',
        maxFiles: '14d',
        format: format.combine(
          format.json(),
          format.timestamp(),
          format.prettyPrint(),
        ),
      }),

      new transports.DailyRotateFile({
        level: 'info',
        filename: 'logs/combined-%DATE%.log',
        datePattern: 'YYYY-MM-DD-HH',
        zippedArchive: true,
        maxSize: '20m',
        maxFiles: '14d',
        format: format.combine(
          format.json(),
          format.timestamp(),
          format.prettyPrint(),
        ),
      }),
    ],
  });
}

const globalLog = logger('Global');
const dbLog = logger('Database');
const authLog = logger('Auth');

process.on('unhandledRejection', (error: Error) => {
  globalLog.error(`Unhandled Rejection : ${error.message || error}`);

  process.exit(1);
});

process.on('uncaughtException', (error: Error) => {
  globalLog.error(`Uncaught Exceptions : ${error.message || error}`);

  process.exit(1);
});

process.on('warning', (warning) => {
  globalLog.warn(`Warning : ${warning.message || warning}`);
});

export { globalLog, dbLog, authLog };
