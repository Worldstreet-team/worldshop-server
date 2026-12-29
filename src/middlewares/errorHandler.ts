import { IS_PROD } from '../configs/envConfig';
import { Request, Response, NextFunction } from 'express';
import { isHttpError } from 'http-errors';
import { globalLog } from '../configs/loggerConfig';

interface CustomError extends Error {
    statusCode: number;
    status: string;
}

const GENERIC_MESSAGE = 'Something went wrong on our side. Please try again in a moment.';

const publicMessage = (err: CustomError): string => {
    const writtenForUsers = err.statusCode < 500 || (isHttpError(err) && err.statusCode !== 500);
    return writtenForUsers ? err.message : GENERIC_MESSAGE;
};

const sendDevError = (err: CustomError, res: Response): void => {
    res.status(err.statusCode).send({
        status: err.status,
        message: publicMessage(err),
        stack: err.stack,
    });
};

const sendProdError = (err: CustomError, res: Response): void => {
    res.status(err.statusCode).send({
        status: err.status,
        message: publicMessage(err),
    });
};

export default (err: CustomError, _req: Request, res: Response, _next: NextFunction) => {
    globalLog.error('Unhandled error:', { message: err.message, stack: err.stack });

    err.statusCode = err.statusCode ?? 500;
    err.status = err.statusCode >= 400 && err.statusCode < 500 ? 'fail' : 'error';

    IS_PROD ? sendProdError(err, res) : sendDevError(err, res);
};
