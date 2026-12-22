import createError from 'http-errors';

export const invalidFolder = () => createError(400, 'Invalid upload folder');

export const noFilesProvided = () => createError(400, 'No files provided.');

export const noKeysProvided = () => createError(400, 'Provide an array of image keys to delete.');

export const notYourImages = () => createError(403, 'You can only delete images that belong to your own store.');

export const missingImageScope = () => createError(500, 'Image route used without a store or mall.');
