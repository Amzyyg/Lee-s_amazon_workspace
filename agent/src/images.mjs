import { AgentError, invalid } from './errors.mjs';

export const IMAGE_LIMITS = { count: 4, perImageBytes: 5 * 1024 * 1024, totalBytes: 10 * 1024 * 1024 };
const MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
function matchesMime(bytes, mime) {
  if (mime === 'image/png') return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mime === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  return bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
}
export function validateImages(input = []) {
  if (!Array.isArray(input) || input.length > IMAGE_LIMITS.count) invalid('每条消息最多4张图片。');
  let total = 0;
  return input.map((image, index) => {
    if (!image || !MIME_TYPES.includes(image.mimeType) || typeof image.data !== 'string') invalid('图片只支持PNG、JPEG、WebP。');
    if (!image.data.length || image.data.length > 4 * Math.ceil(IMAGE_LIMITS.perImageBytes / 3) || image.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image.data)) invalid('图片数据无效或超过每张5MiB限制。');
    const bytes = Buffer.from(image.data, 'base64');
    if (!bytes.length || bytes.length > IMAGE_LIMITS.perImageBytes || bytes.toString('base64') !== image.data || !matchesMime(bytes, image.mimeType)) invalid('图片内容与格式不匹配或超过每张5MiB限制。');
    total += bytes.length;
    if (total > IMAGE_LIMITS.totalBytes) invalid('每条消息图片合计不能超过10MiB。');
    const name = typeof image.name === 'string' && image.name.trim() ? image.name.trim().slice(0, 180) : `图片${index + 1}`;
    return { name, mimeType: image.mimeType, data: image.data };
  });
}
export function hasImageHistory(record) {
  return record.messages.some(message => message.images?.length) || record.entries.some(entry => Array.isArray(entry.message?.content) && entry.message.content.some(block => block.type === 'image'));
}
export function requireImageModel(model, required) {
  if (required && model.supportsImages !== true) throw new AgentError(400, 'imageModelRequired', '当前消息或会话历史包含图片，请选择已启用图片输入的模型，或另建纯文本会话。');
}
