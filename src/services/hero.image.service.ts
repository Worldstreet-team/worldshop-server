import { globalLog as logger } from '../configs/loggerConfig';
import { collapseToR2Key, signR2Key } from '../utils/signUrl';
import { deleteImage } from './upload.service';

type WithImage = { id: string; image: string };

const isShippedWithClient = (image: string): boolean => image.startsWith('/');

export const toStoredImage = (value: string): string => collapseToR2Key(value);

export const hasImage = <T extends { image: string | null }>(slide: T): slide is T & { image: string } =>
  slide.image !== null;

export async function withImageUrl<T extends WithImage>(slide: T): Promise<Omit<T, 'image'> & { image: string | null }> {
  try {
    return { ...slide, image: await signR2Key(slide.image) };
  } catch (err) {
    logger.warn('[Hero] Could not sign slide image', { slideId: slide.id, error: (err as Error).message });
    return { ...slide, image: null };
  }
}

export async function discardImage(image: string): Promise<void> {
  if (isShippedWithClient(image)) return;
  try {
    await deleteImage(image);
  } catch (err) {
    logger.warn('[Hero] Could not delete slide image', { image, error: (err as Error).message });
  }
}
