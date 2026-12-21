const fs = require('fs');
const path = require('path');
const { v2: cloudinary } = require('cloudinary');
const env = require('./env');

const hasCloudinary =
  Boolean(env.cloudinary.cloudName) &&
  Boolean(env.cloudinary.apiKey) &&
  Boolean(env.cloudinary.apiSecret);

if (hasCloudinary) {
  cloudinary.config({
    cloud_name: env.cloudinary.cloudName,
    api_key: env.cloudinary.apiKey,
    api_secret: env.cloudinary.apiSecret,
  });
}

const uploadsDir = path.join(__dirname, '..', '..', 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

/**
 * Upload an image buffer either to Cloudinary (if configured)
 * or to local /server/uploads fallback and return its public URL path.
 */
async function uploadImageBuffer(file, folder = 'tournament-auction') {
  if (!file) return null;

  if (hasCloudinary) {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder, resource_type: 'image' },
        (error, result) => {
          if (error) return reject(error);
          resolve(result.secure_url);
        }
      );
      stream.end(file.buffer);
    });
  }

  const ext = path.extname(file.originalname || '').toLowerCase() || '.png';
  const safeExt = ['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext) ? ext : '.png';
  const filename = `${Date.now()}-${Math.round(Math.random() * 1e9)}${safeExt}`;
  const fullPath = path.join(uploadsDir, filename);
  await fs.promises.writeFile(fullPath, file.buffer);
  return `/uploads/${filename}`;
}

module.exports = { uploadImageBuffer, uploadsDir, hasCloudinary };
